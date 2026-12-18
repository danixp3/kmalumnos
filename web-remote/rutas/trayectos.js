// El mapa y el desglose de tiempos viven en el dispositivo de la cuenta.
const Trayectos=(()=>{
  const {xinzo}=MotorRuta;
  const huella='c1b48a06d6472733fc7b6582b352d435ebf5be9e2a24a9adddf62a457bd78467';
  async function paquete(datos){
    const hash=await crypto.subtle.digest('SHA-256',datos);
    if(Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('')!==huella)
      throw Error('La descarga está incompleta. Vuelve a intentarlo.');
    const n=new DataView(datos).getUint32(0,true);
    const {b,red,piezas}=JSON.parse(new TextDecoder().decode(new Uint8Array(datos,4,n)));
    let pos=4+n;
    const pares=piezas.map(([k,len])=>{
      const pieza=datos.slice(pos,pos+len);
      pos+=len;
      return ['eje/'+k,pieza];
    });
    pares.push(['red/'+xinzo.id,red]);
    return {pares,area:{b,nombre:xinzo.nombre,trayecto:xinzo,vector:true,fecha:Date.now(),bytes:datos.byteLength,edicion:huella}};
  }
  // Cuadrícula para consultar solo segmentos cercanos a cada lectura del GPS.
  function indice(red){
    const celdas=new Map(),celda=x=>Math.floor(x*500);
    for(const [tipo,linea] of red){
      for(let i=1;i<linea.length;i++){
        const a=linea[i-1],b=linea[i];
        for(let x=celda(Math.min(a[0],b[0])-.0003);x<=celda(Math.max(a[0],b[0])+.0003);x++){
          for(let y=celda(Math.min(a[1],b[1])-.0003);y<=celda(Math.max(a[1],b[1])+.0003);y++){
            const clave=x+','+y;
            if(!celdas.has(clave))celdas.set(clave,[]);
            celdas.get(clave).push({a,b,tipo});
          }
        }
      }
    }
    return p=>celdas.get(celda(p[0])+','+celda(p[1]))||[];
  }
  function clasificador(t,red=[]){
    const cercanos=indice(red);
    return (p,ant)=>{
      const origen=MotorRuta.dist(p,t.puntos[0]),destino=MotorRuta.dist(p,t.puntos.at(-1));
      let mejor=18,tipo='';
      for(const {a,b,tipo:k} of cercanos(p)){
        const d=MotorRuta.segmento(p,a,b);
        if(d>=mejor)continue;
        // Rechazar cruces transversales (puentes sobre la autovía, por ejemplo).
        if(ant&&MotorRuta.dist(ant,p)>8){
          const x=(p[0]-ant[0])*.74,y=p[1]-ant[1],u=(b[0]-a[0])*.74,v=b[1]-a[1];
          if(Math.abs(x*u+y*v)<.75*Math.hypot(x,y)*Math.hypot(u,v))continue;
        }
        mejor=d;tipo=k;
      }
      if(tipo==='autovia'||tipo==='enlace')return tipo;
      if(origen<t.radios[0]&&origen<destino)return 'origen';
      if(destino<t.radios[1])return 'destino';
      return tipo||'transito';
    };
  }
  async function motor(db,t){
    const red=t.id===xinzo.id?await db.leer('mapas','red/'+t.id):[];
    return clasificador(t,red||[]);
  }
  const etiquetas=t=>({origen:t.origen,destino:t.destino,autovia:'Autovía · A-52',enlace:'Enlaces',nacional:'N-525',transito:'Otros tramos'});
  function medir(grupo,clasificar){
    const partes=[];
    let anterior;
    for(let i=1;i<grupo.length;i++){
      const a=grupo[i-1],p=grupo[i],ms=p[2]-a[2],m=MotorRuta.dist(a,p);
      if(!(ms>0&&ms<=30000&&m<=200&&m<10+ms*.055)||a[3]>25||p[3]>25){
        anterior=null;continue;
      }
      const tipo=clasificar(p,a);
      if(anterior?.tipo!==tipo){
        anterior={tipo,ms:0,m:0,corte:!anterior};
        partes.push(anterior);
      }
      anterior.ms+=ms;anterior.m+=m>=3?m:0;
    }
    return partes.map(r=>({...r,m:Math.round(r.m)}));
  }
  function resumen(grupos){
    const totales=new Map(),pasos=[];
    let entradas=0,salidas=0,ms=0,m=0;
    for(const partes of grupos){
      let anterior;
      for(const p of partes){
        if(p.corte)anterior=null;
        if(!totales.has(p.tipo))totales.set(p.tipo,{ms:0,m:0});
        const suma=totales.get(p.tipo);
        suma.ms+=p.ms;suma.m+=p.m;ms+=p.ms;m+=p.m;
        if((p.tipo==='origen'||p.tipo==='destino')&&pasos.at(-1)!==p.tipo&&p.ms>=5000)pasos.push(p.tipo);
        // Solo contamos transiciones observadas entre ramal y calzada en el mismo tramo.
        if(p.m>=35&&anterior?.m>=35){
          if(p.tipo==='autovia'&&anterior.tipo==='enlace')entradas++;
          if(p.tipo==='enlace'&&anterior.tipo==='autovia')salidas++;
        }
        anterior=p;
      }
    }
    return {totales,pasos,entradas,salidas,ms,m};
  }
  const distancia=m=>(m/1000).toLocaleString('es-ES',{maximumFractionDigits:1})+' km';
  function tiempo(ms){
    const s=Math.round(ms/1000),min=Math.floor(s/60);
    return min>=60?Math.floor(min/60)+' h '+(min%60)+' min':min?min+' min '+s%60+' s':s+' s';
  }
  function descripcion(t,r){
    const nombres=etiquetas(t);
    if(!r.ms)return 'Sin señal suficiente';
    if(r.pasos.length>=3)return 'Ida y vuelta';
    if(r.pasos.length===2)return nombres[r.pasos[0]]+' → '+nombres[r.pasos[1]];
    return r.pasos.length?nombres[r.pasos[0]]:'En carretera';
  }
  function pintar(caja,t,grupos,acumulado=false){
    const r=resumen(grupos),nombres=etiquetas(t);
    caja.replaceChildren();
    function texto(tag,txt,padre=caja){
      const elemento=document.createElement(tag);elemento.textContent=txt;padre.append(elemento);return elemento;
    }
    if(!acumulado)texto('h3',descripcion(t,r));
    if(!r.ms)return;
    const total=texto('div','');total.className='rt-total';
    texto('strong',tiempo(r.ms),total);texto('span',distancia(r.m)+' GPS',total);
    const barra=texto('div','');barra.className='rt-reparto';barra.setAttribute('aria-hidden','true');
    for(const [k,dato] of r.totales){
      const franja=texto('i','',barra);franja.dataset.tipo=k;franja.style.flexGrow=dato.ms;
      const fila=texto('div','');fila.className='rt-tiempo';
      texto('i','',fila).dataset.tipo=k;texto('span',nombres[k],fila);
      texto('b',tiempo(dato.ms),fila);texto('span',distancia(dato.m),fila);
    }
    if(r.totales.has('autovia'))texto('p',r.entradas+(r.entradas===1?' incorporación':' incorporaciones')+' · '+r.salidas+(r.salidas===1?' salida':' salidas'));
  }
  function revision(v,t,grupos,sesiones){
    const panel=document.createElement('section');panel.className='rt-balance';
    v.panel.prepend(panel);
    const anteriores=sesiones.filter(s=>s.trayecto?.id===t.id&&s.desglose);
    return ()=>{
      const elegidos=grupos();
      pintar(panel,t,elegidos);
      if(anteriores.length){
        const detalles=document.createElement('details');
        detalles.innerHTML='<summary>Acumulado del alumno en este trayecto</summary>';
        pintar(detalles,t,[...anteriores.flatMap(s=>s.desglose),...elegidos],true);
        panel.append(detalles);
      }
      const nota=document.createElement('p');
      nota.textContent='Estimación local por GPS. Se excluyen pausas y saltos de señal. No cambia el cuentakilómetros.';
      panel.append(nota);
    };
  }
  function preparar(I,areas,sesiones){
    const sel=document.getElementById('rt-trayecto');
    if(!sel)return;
    const opciones=areas.map(a=>a.trayecto).filter(Boolean).reverse();
    sel.closest('div').hidden=!opciones.length;
    if(!opciones.length){delete I.trayecto;return}
    sel.options.length=1;
    for(const t of opciones)sel.add(new Option(t.nombre,t.id));
    sel.value=I.trayecto?.id??(I.trayecto===null?'':opciones[0]?.id||'');
    const actualizar=()=>{
      I.trayecto=opciones.find(t=>t.id===sel.value)||null;
      const t=I.trayecto;
      const nota=document.getElementById('rt-acumulado');
      if(!t){nota.textContent='';return}
      const grupos=sesiones.filter(s=>s.trayecto?.id===t.id).flatMap(s=>s.desglose||[]);
      const r=resumen(grupos);
      nota.textContent='Detecta la ida y la vuelta con el GPS. '+(r.ms?'Este alumno lleva '+tiempo(r.ms)+' en este trayecto.':'Puedes combinarlo con una zona GPS.');
    };
    sel.onchange=actualizar;actualizar();
  }
  // Para otras localidades se unen las áreas urbanas con una franja. Un itinerario
  // de Windows aporta la geometría real de la carretera, en lugar de rectas.
  function crear(lugares,linea){
    const primero=lugares[0],ultimo=lugares.at(-1),puntos=lugares.map(l=>l.puntos[0]);
    const nombre=primero.nombre+' ↔ '+ultimo.nombre+(lugares.length>2?' · Por '+lugares.slice(1,-1).map(l=>l.nombre).join(', '):'');
    const distancia=MotorRuta.dist(puntos[0],puntos.at(-1));
    if(distancia<1000)throw Error('Elige dos localidades distintas, separadas al menos un kilómetro.');
    const radios=[Math.min(1800,distancia*.35),Math.min(3500,distancia*.45)];
    const id=JSON.stringify(linea?[...puntos,linea[Math.floor(linea.length/2)]]:puntos);
    const trayecto={id,nombre,origen:primero.nombre,destino:ultimo.nombre,puntos,radios};
    const cajas=[MapasCiudad.limites([puntos[0]],2.5),MapasCiudad.limites([puntos.at(-1)],4)];
    const camino=linea?MotorRuta.simplificar(linea,100):puntos;
    for(let i=1;i<camino.length;i++){
      const a=camino[i-1],b=camino[i];
      const n=Math.max(1,Math.ceil(MotorRuta.dist(a,b)/1800));
      if(cajas.length+n>800)throw Error('El trayecto es demasiado largo. Divídelo en varias descargas.');
      const paso=j=>[a[0]+(b[0]-a[0])*j/n,a[1]+(b[1]-a[1])*j/n];
      for(let j=0;j<n;j++)cajas.push(MapasCiudad.limites([paso(j),paso(j+1)],linea?1:2.5));
    }
    const b=MapasCiudad.limites(cajas.flatMap(c=>[c.slice(0,2),c.slice(2)]),0);
    return {nombre,b,trayecto,cajas};
  }
  return {xinzo,paquete,clasificador,motor,etiquetas,medir,resumen,descripcion,revision,preparar,crear};
})();

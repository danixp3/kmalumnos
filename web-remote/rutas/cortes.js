// Las estimaciones se dibujan en una capa aparte. Nunca entran en tramos, en las
// visitas, en la cobertura de calles, en tiempos de práctica ni en el cuentakilómetros.
const CortesGPS=(()=>{
  const Motor=typeof module==='undefined'?MotorRuta:require('./motor');
  const Red=typeof module==='undefined'?RedCortes:require('./red-cortes');
  const {dist}=Motor;
  const {direccion,coseno,proyectar}=Red;
  let archivo,red;
  // El worker conserva el archivo público en la caché del piloto. Sin peticiones de coordenadas.
  function preparar(){
    if(!archivo)archivo=(async()=>{
      const r=await fetch('rutas/red-ourense.bin?v=13',{signal:AbortSignal.timeout(15000)});
      if(!r.ok)throw Error();
      const datos=await r.arrayBuffer();
      const hash=await crypto.subtle.digest('SHA-256',datos);
      if(Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('')!==
        '8990ba351b3989f21df0817759451f5889e2bf43f098fc6d55afb191ce1cfc87')throw Error();
      return datos;
    })().catch(()=>{archivo=null;return null});
    return archivo;
  }
  async function cargar(){
    if(red)return red;
    const bin=await preparar();
    if(!bin||typeof DecompressionStream==='undefined')return null;
    const flujo=new Blob([bin]).stream().pipeThrough(new DecompressionStream('gzip'));
    const datos=await new Response(flujo).json();
    return red??=Red.crear(datos);
  }
  // Conservar los límites de tiempo y el ordinal original al simplificar o quitar un tramo.
  function extremos(grupos,F){
    const ocultas=new Set(F.ocultaciones||[]);
    return grupos.map((g,i)=>{
      const a=g[0],z=g.at(-1),previo=grupos[i-1]?.at(-1);
      const pausa=!!previo&&F.cortes?.some(t=>previo[2]<t&&t<=a[2]&&!ocultas.has(t));
      return {orden:i,inicio:a[2],fin:z[2],entrada:a[3],salida:z[3],pausa:!!pausa,
        alEmpezar:rumbo(g,false),alTerminar:rumbo(g,true)};
    });
  }
  function rumbo(g,final){
    const p=final?g.at(-1):g[0];
    for(let i=1;i<g.length;i++){
      const q=final?g[g.length-i-1]:g[i];
      if(dist(p,q)>=8)return final?direccion(q,p):direccion(p,q);
    }
    return null;
  }
  function longitud(linea){
    let m=0;
    for(let i=1;i<linea.length;i++)m+=dist(linea[i-1],linea[i]);
    return m;
  }
  // Un itinerario importado solo aporta geometría si ambos extremos se proyectan
  // en un único paso por la vía y aparecen en el mismo orden del recorrido previsto.
  function porItinerario(linea,a,b,u,v,max){
    if(!linea?.length||!u||!v)return null;
    const salidas=[],llegadas=[];
    let m=0;
    for(let i=1;i<linea.length;i++){
      const x=linea[i-1],y=linea[i],s=direccion(x,y);
      for(const [p,dir,lista] of [[a,u,salidas],[b,v,llegadas]]){
        if(coseno(s,dir)<.65)continue;
        const q=proyectar(p,x,y),d=dist(q,p);
        if(d>13)continue;
        const punto={i,q,d,m:m+dist(x,q)},previo=lista.at(-1);
        if(!previo||punto.m-previo.m>24)lista.push(punto);
        else if(d<previo.d)lista[lista.length-1]=punto;
      }
      m+=dist(x,y);
    }
    if(salidas.length!==1||llegadas.length!==1)return null;
    const x=salidas[0],y=llegadas[0];
    if(y.m<=x.m||y.m-x.m>max)return null;
    return [a,x.q,...linea.slice(x.i,y.i),y.q,b];
  }
  function enlazar(primero,segundo,anterior,siguiente,grafo,itinerario){
    if(!primero?.length||!segundo?.length||siguiente.orden!==anterior.orden+1||siguiente.pausa)return null;
    const a=primero.at(-1).slice(0,2),b=segundo[0].slice(0,2),d=dist(a,b);
    const antiguo=anterior.antiguo&&siguiente.antiguo;
    const segundos=antiguo?null:(siguiente.inicio-anterior.fin)/1000;
    // En un bucle corto los extremos pueden coincidir aunque falte casi toda la vuelta.
    if(!(d>=6&&d<=4000)||anterior.salida>25||siguiente.entrada>25)return null;
    if(!antiguo&&(!(segundos>0&&segundos<=180)||d>segundos*43+10||
       anterior.inicio>anterior.fin||siguiente.inicio>siguiente.fin||segundos>45&&d<segundos*.85))return null;
    const u=anterior.alTerminar||rumbo(primero,true),v=siguiente.alEmpezar||rumbo(segundo,false),eje=direccion(a,b);
    if(!u||!v||coseno(u,eje)<-.55||coseno(v,eje)<-.55||coseno(u,v)<-.85)return null;
    const alineado=coseno(u,eje)>.8&&coseno(v,eje)>.8;
    if(antiguo&&(!alineado||d>120))return null;
    const max=Math.min(5000,antiguo?d*1.25+8:Math.min(d*1.8+30,segundos*43+10));
    let linea;
    if(grafo?.contiene(a)&&grafo.contiene(b)){
      linea=grafo.calcular(a,b,u,v,max,segundos??Infinity);
    }else{
      linea=porItinerario(itinerario,a,b,u,v,max);
      if(!linea&&alineado&&d<=(antiguo?25:45))linea=[a,b];
    }
    if(!linea)return null;
    const m=longitud(linea);
    if(m>max||!Number.isFinite(m))return null;
    return {linea,m,segundos};
  }
  function calcular(grupos,datos,grafo,itinerario){
    const enlaces=[];
    for(let i=1;i<grupos.length;i++){
      const anterior=datos[i-1],siguiente=datos[i];
      if(!anterior||!siguiente)continue;
      const enlace=enlazar(grupos[i-1],grupos[i],anterior,siguiente,grafo,itinerario);
      if(enlace)enlaces.push({...enlace,i});
    }
    return enlaces;
  }
  function vista(v,itinerario,revision){
    let anterior='',ultima,grafo,solicitada=false,lista=false;
    const leyenda=document.createElement('span');
    leyenda.className='rt-generado';leyenda.hidden=true;
    leyenda.innerHTML='<span>GPS</span><span>Estimado</span>';
    v.q('.rt-mapa').append(leyenda);
    function mostrar(grupos,datos,omitir=new Set()){
      if(grupos.length<2)return;
      ultima=[grupos,datos,omitir];
      if(!solicitada){
        solicitada=true;
        cargar().catch(()=>null).then(redLocal=>{
          if(!v.d.open)return;
          grafo=redLocal;lista=true;mostrar(...ultima);
        });
      }
      if(!lista)return;
      // En marcha solo cambia el extremo del último corte al obtener rumbo de salida.
      const clave=grupos.length+'-'+!!rumbo(grupos.at(-1),false)+'-'+[...omitir].join(',');
      if(clave===anterior)return;
      anterior=clave;
      const enlaces=calcular(grupos,datos,grafo,itinerario).filter(e=>!omitir.has(e.i)&&!omitir.has(e.i-1));
      if(enlaces.length||!leyenda.hidden){
        const lineas=enlaces.map(e=>e.linea);
        v.lineas('borde-estimados',lineas,'contorno',8);
        v.lineas('estimados',lineas,'estimado',5,true);
      }
      leyenda.hidden=!enlaces.length;
      if(revision)revision(enlaces);
    }
    return mostrar;
  }
  function revisar(v,sesion,plan,omitir,antes){
    const grupos=sesion.tramos;
    const datos=sesion.extremosGPS||grupos.map((_,orden)=>({orden,antiguo:true}));
    const panel=document.createElement('section');panel.className='rt-cortes';panel.hidden=true;
    antes.before(panel);
    const mostrar=vista(v,plan?.ruta?.linea,enlaces=>{
      panel.replaceChildren();
      const activos=grupos.filter((_,i)=>!omitir.has(i)).length;
      panel.hidden=activos<2;
      if(panel.hidden)return;
      const titulo=document.createElement('h3');
      titulo.textContent=enlaces.length===1?'1 tramo estimado':enlaces.length?enlaces.length+' tramos estimados':'Cortes del GPS';
      const texto=document.createElement('p');
      texto.textContent=enlaces.length?'La línea discontinua une los tramos automáticamente. No suma kilómetros ni calles practicadas.':
        'Se mantienen separados los tramos sin una continuación fiable.';
      if(enlaces.length&&enlaces.length<activos-1)texto.textContent+=' Hay otros cortes sin unir.';
      if(datos.some(e=>e.antiguo))texto.textContent+=' Registro antiguo sin horas por tramo.';
      panel.append(titulo,texto);
      for(const e of enlaces){
        const boton=document.createElement('button');boton.className='btn btn-sec rt-item';
        const tiempo=e.segundos===null?'': ' · '+Math.round(e.segundos)+' s';
        boton.textContent='Ver '+e.i+' → '+(e.i+1)+' · '+ZonasGPS.distancia(e.m)+tiempo;
        boton.setAttribute('aria-label','Ver estimación del tramo '+e.i+' al '+(e.i+1)+', '+ZonasGPS.distancia(e.m)+tiempo);
        boton.dataset.rapido='';
        boton.onclick=()=>v.encuadrar(e.linea);
        panel.append(boton);
      }
    });
    return {actualizar:()=>mostrar(grupos,datos,omitir),datos};
  }
  return {preparar,cargar,extremos,calcular,vista,revisar};
})();
if(typeof module!=='undefined')module.exports=CortesGPS;

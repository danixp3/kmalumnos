// Editor de escritorio. Las calles se recortan antes de enviarlas al móvil.
const EditorZonas=(()=>{
  const M=typeof module==='undefined'?MotorRuta:require('../web-remote/rutas/motor');
  const Z=typeof module==='undefined'?ZonasGPS:require('../web-remote/rutas/zonas');
  const bordes=ps=>ps.map((a,i)=>[a,ps[(i+1)%ps.length]]);
  function cruce(a,b,c,d){
    const x=b[0]-a[0],y=b[1]-a[1],u=d[0]-c[0],v=d[1]-c[1];
    const det=x*v-y*u;
    if(Math.abs(det)<1e-16)return null;
    const t=((c[0]-a[0])*v-(c[1]-a[1])*u)/det;
    const s=((c[0]-a[0])*y-(c[1]-a[1])*x)/det;
    return t>=0&&t<=1&&s>=0&&s<=1?t:null;
  }
  function comprobar(ps){
    const lados=bordes(ps);
    if(ps.length<3||ps.length>64)throw Error('Marca entre 3 y 64 esquinas');
    let area=0;
    for(const [i,[a,b]] of lados.entries()){
      area+=a[0]*b[1]-b[0]*a[1];
      if(M.dist(a,b)<2)throw Error('Separa las esquinas al menos dos metros');
      for(let j=i+2;j<lados.length;j++){
        if(!i&&j===lados.length-1)continue;
        if(cruce(a,b,...lados[j])!=null)throw Error('El contorno se cruza. Mueve las esquinas para corregirlo.');
      }
    }
    if(Math.abs(area)<1e-9)throw Error('Amplía el terreno');
  }
  function dentro(p,lados){
    let si=false;
    for(const [a,b] of lados){
      if(M.segmento(p,a,b)<.01)return true;
      if((a[1]>p[1])!==(b[1]>p[1])&&p[0]<a[0]+(p[1]-a[1])*(b[0]-a[0])/(b[1]-a[1]))si=!si;
    }
    return si;
  }
  // Cortar por todas las entradas y salidas, también en polígonos cóncavos o solapados.
  function recortar(coords,poligonos){
    const limites=poligonos.map(bordes),salida=[];
    let linea=null;
    for(let i=1;i<coords.length;i++){
      const a=coords[i-1],b=coords[i],cortes=[0,1];
      for(const lados of limites)for(const [c,d] of lados){
        const t=cruce(a,b,c,d);
        if(t!=null)cortes.push(t);
      }
      cortes.sort((x,y)=>x-y);
      for(let j=1;j<cortes.length;j++){
        const t=cortes[j-1],u=cortes[j];
        if(u-t<1e-8)continue;
        const medio=Z.interpolar(a,b,(t+u)/2);
        if(!limites.some(l=>dentro(medio,l))){linea=null;continue}
        if(!linea){linea=[Z.interpolar(a,b,t)];salida.push(linea)}
        linea.push(Z.interpolar(a,b,u));
      }
    }
    return salida.filter(l=>Z.longitud(l)>=5);
  }
  function reunir({terrenos,extras,omitidas}){
    const vias=new Map(),resultado=[];
    for(const {ps,calles} of terrenos)for(const via of calles){
      if(!vias.has(via.id))vias.set(via.id,{via,poligonos:[]});
      vias.get(via.id).poligonos.push(ps);
    }
    for(const via of extras)vias.set(via.id,{via});
    for(const {via,poligonos} of vias.values()){
      if(omitidas.includes(via.id))continue;
      for(const coords of poligonos?recortar(via.coords,poligonos):[via.coords]){
        if(Z.longitud(coords)>=5)resultado.push({...via,coords});
      }
    }
    return resultado.sort((a,b)=>a.id-b.id);
  }
  function limites(ps){
    const xs=ps.map(p=>p[0]),ys=ps.map(p=>p[1]);
    return [Math.min(...xs),Math.min(...ys),Math.max(...xs),Math.max(...ys)];
  }
  // Suavizar el temblor del ratón, sin convertir un entrante en un rectángulo.
  function manoAlzada(puntos,tolerancia=2){
    if(puntos.length<3)throw Error('Dibuja el contorno manteniendo pulsado el ratón');
    let ps=puntos.slice();
    while(ps.length>3&&M.dist(ps[0],ps.at(-1))<Math.max(3,tolerancia*2))ps.pop();
    let metros=Math.max(2,tolerancia);
    let esquinas;
    do{
      esquinas=M.simplificar(ps,metros);
      metros*=1.3;
    }while(esquinas.length>64);
    comprobar(esquinas);
    return esquinas;
  }
  function crear(v,db,alumnos){
    const {q,boton}=v,panel=q('#rt-editor-zonas');
    panel.innerHTML=`<label>Zona guardada<select id="zg-lista"><option value="">Nueva zona</option></select></label>
      <label>Nombre de la zona<input id="zg-nombre" placeholder="Ej. A Ponte" maxlength="80"></label>
      <h3 id="zg-titulo">Delimitar terreno</h3>
      <div id="zg-forma" class="rt-row"><button class="btn btn-outline rt-on" aria-pressed="true" id="zg-puntos">Por puntos</button><button class="btn btn-outline" aria-pressed="false" id="zg-libre">Mano alzada</button></div>
      <p id="zg-ayuda"></p>
      <div class="rt-row"><button class="btn btn-outline" id="zg-dibujar">Añadir terreno</button><button class="btn btn-outline" id="zg-atras">Deshacer</button></div>
      <div class="rt-row" id="zg-acciones"><button class="btn btn-outline" id="zg-cancelar">Cancelar</button><button class="btn btn-primary" id="zg-cerrar">Detectar calles</button></div>
      <div id="zg-resumen"></div>
      <div class="rt-row"><button class="btn btn-primary" id="zg-guardar">Guardar zona</button><button class="btn btn-outline" id="zg-exportar">Exportar copia</button></div>
      <p id="zg-sync">Al guardar, la zona aparecerá en el móvil de la misma cuenta.</p>
      <details id="zg-terrenos"><summary>Editar terrenos</summary><div></div></details>
      <details id="zg-detalle"><summary>Revisar calles</summary><div id="zg-calles"></div></details>`;
    const lista=q('#zg-lista'),nombre=q('#zg-nombre');
    const vacia=()=>({terrenos:[],extras:[],omitidas:[]});
    let zona=vacia(),borrador=[],vias=[],marcas=[],guardadas=[],ocupado=false,cambios=false;
    const historial=[];
    const progreso=document.createElement('section');progreso.hidden=true;
    progreso.innerHTML=`<label>Alumno<select id="zg-alumno"><option value="">Selecciona un alumno</option></select></label>
      <label>Zona GPS<select id="zg-zona"></select></label>
      <div id="zg-resultado"></div><p id="zg-estado"></p><div id="zg-pendientes"></div>`;
    panel.after(progreso);
    const alumno=q('#zg-alumno'),selector=q('#zg-zona');
    for(const a of alumnos)if(!a.deleted&&!a.anonimizado_en&&!a.nombre?.startsWith('Alumno anonimizado')){
      alumno.add(new Option([a.nombre,a.apellidos,a.permiso].filter(Boolean).join(' · '),String(a.id)));
    }
    const activo=()=>!panel.hidden||!progreso.hidden;
    const datos=()=>Z.validar({tipo:'zonaGPS',version:1,nombre:nombre.value,vias});
    const carga=db.leer('meta','zonasGPS').then(datos=>{
      guardadas=datos||[];
      for(const z of guardadas)lista.add(new Option(z.nombre,z.id));
    }).catch(()=>{lista.disabled=true;v.aviso('No se pudieron leer las zonas guardadas')});
    async function publicar(){
      await carga;
      if(!guardadas.length)return;
      const el=q('#zg-sync');
      try{
        const ok=await SyncZonas.publicar(db,reunir);
        if(!ok){el.textContent='Guardada en este equipo. Inicia sesión para compartir con el móvil.';return}
        el.textContent='Sincronizada con la cuenta. Disponible en el móvil al conectarse.';
      }catch{el.textContent='Guardada aquí. Envío al móvil pendiente, se reintentará automáticamente.'}
    }
    let turno=0;
    function limpiarAvance(){
      for(const k of ['pendientes','hechas','elegida'])if(v.map.getSource('zg-'+k))v.lineas('zg-'+k,[],'verde');
      q('#zg-resultado').replaceChildren();q('#zg-pendientes').replaceChildren();q('#zg-estado').textContent='';
    }
    async function avance(encuadrar=true){
      if(progreso.hidden||!v.d.open)return;
      const n=++turno,aid=Number(alumno.value),elegida=guardadas.find(g=>g.id===selector.value);
      const vigente=()=>turno===n&&v.d.open&&!progreso.hidden;
      if(encuadrar){limpiarAvance();v.aviso('')}
      if(!elegida||!aid){
        v.info(!elegida?'Guarda una zona primero':'Selecciona un alumno');v.estado('Progreso');return;
      }
      const a=alumnos.find(x=>x.id===aid);
      const plazos=await db.leer('meta','plazos')||{};
      if(!vigente())return;
      if(!a||a.anonimizado_en||a.deleted||plazos[aid]&&plazos[aid]<=hoyISO()){
        limpiarAvance();v.info('Progreso no disponible');return;
      }
      const z=Z.validar({tipo:'zonaGPS',version:1,nombre:elegida.nombre,vias:reunir(elegida.zona)});
      const plan=await SyncZonas.version(elegida.id,z);
      const motor=Z.seguimiento(z);
      const pintarDatos=async()=>{
        const filas=(await SyncZonas.guardados(db,aid)).filter(r=>r.datos.plan===plan);
        if(!vigente())return;
        const r=motor.resumen(motor.combinar({},filas.flatMap(f=>f.datos.cobertura)));
        v.lineas('zg-pendientes',r.faltan,'muted',3,true);
        v.lineas('zg-hechas',r.hechas,'verde',5);
        v.lineas('zg-elegida',[],'fuerte',5,true);
        v.info(r.porcentaje===100?'100 % · Zona completa':r.porcentaje+' % · Faltan '+Z.distancia(r.total-r.metros));
        if(encuadrar){v.encuadrar(z.vias.flatMap(c=>c.coords));encuadrar=false}
        q('#zg-resultado').innerHTML=`<h3>${r.porcentaje} % recorrido</h3><div class="zg-barra"><i style="width:${r.porcentaje}%"></i></div>
          <div class="zg-leyenda"><span>Recorrido</span><span>Pendiente</span></div>
          <p>${Z.distancia(r.metros)} de ${Z.distancia(r.total)} · ${filas.length} ${filas.length===1?'práctica':'prácticas'}</p>`;
        const pendientes=q('#zg-pendientes');
        pendientes.innerHTML=r.faltan.length?'<h3>Calles pendientes</h3>':'';
        for(const [nombre,p] of [...r.pendientes].sort(([a],[b])=>a.localeCompare(b,'es'))){
          const b=document.createElement('button');b.className='btn btn-outline rt-item';b.textContent=nombre+' · '+Z.distancia(p.metros);
          b.onclick=()=>{v.encuadrar(p.grupos.flat());v.lineas('zg-elegida',p.grupos,'fuerte',5,true)};
          pendientes.append(b);
        }
      };
      if(encuadrar&&await db.leer('meta','consultadaGPS:'+aid))await pintarDatos();
      if(!vigente())return;
      try{
        const cambio=await SyncZonas.avances(db,aid,SyncZonas.enviar);
        await db.poner('meta','consultadaGPS:'+aid,Date.now());
        if(!vigente())return;
        if(cambio||!q('#zg-resultado').childElementCount)await pintarDatos();
        if(vigente()){v.estado('Sincronizado');q('#zg-estado').textContent='Acumulado de las prácticas terminadas.'}
      }catch{
        if(!vigente())return;
        v.estado('Sin conexión');
        if(!q('#zg-resultado').childElementCount)v.info('Pendiente de recibir el progreso');
        q('#zg-estado').textContent='Sin actualizar. Se reintentará automáticamente.';
      }
    }
    const refrescar=()=>avance().catch(()=>v.aviso('No se pudo consultar la zona'));
    alumno.onchange=selector.onchange=refrescar;
    const reloj=setInterval(()=>avance(false).catch(()=>{}),15000);
    v.d.addEventListener('close',()=>clearInterval(reloj));
    function botones(){
      if(panel.hidden)return;
      q('#zg-cerrar').disabled=ocupado||borrador.length<3;
      q('#zg-acciones').hidden=!dibujando;
      q('#zg-forma').hidden=!dibujando;
      q('#zg-libre').disabled=ocupado;
      q('#zg-puntos').disabled=ocupado;
      q('#zg-dibujar').hidden=dibujando;
      q('#zg-atras').disabled=ocupado||!(dibujando?borrador:historial).length;
      q('#zg-guardar').disabled=q('#zg-exportar').disabled=ocupado||dibujando||!vias.length||!nombre.value.trim();
      q('#zg-guardar').disabled||=lista.disabled;
      q('#zg-cancelar').disabled=ocupado;
      q('#zg-detalle').hidden=!vias.length||dibujando;
      q('#zg-terrenos').hidden=!zona.terrenos.length||dibujando;
      q('#zg-dibujar').disabled=ocupado;
      q('#rt-itinerario').disabled=ocupado;
    }
    let dibujando=true,editando=-1;
    const lienzo=document.createElement('div');
    lienzo.className='zg-libre';lienzo.hidden=true;
    v.q('.rt-lienzo').append(lienzo);
    let libre=false,gesto=null;
    function modo(valor){
      libre=valor;gesto=null;
      for(const [selector,on] of [['#zg-puntos',!valor],['#zg-libre',valor]]){
        q(selector).classList.toggle('rt-on',on);
        q(selector).setAttribute('aria-pressed',String(on));
      }
      pintar();
    }
    q('#zg-puntos').onclick=()=>modo(false);
    q('#zg-libre').onclick=()=>modo(true);
    function muestra(e){
      const r=lienzo.getBoundingClientRect();
      const x=Math.min(r.width,Math.max(0,e.clientX-r.left)),y=Math.min(r.height,Math.max(0,e.clientY-r.top));
      return v.map.unproject([x,y]).toArray();
    }
    lienzo.onpointerdown=e=>{
      if(ocupado||gesto||e.button!==0)return;
      e.preventDefault();lienzo.setPointerCapture(e.pointerId);
      gesto={id:e.pointerId,ps:[muestra(e)]};v.aviso('');
      v.info('Suelta para cerrar el contorno');
    };
    lienzo.onpointermove=e=>{
      if(gesto?.id!==e.pointerId)return;
      const p=muestra(e),ps=gesto.ps;
      if(M.dist(ps.at(-1),p)<2||ps.length>=4096)return;
      ps.push(p);v.lineas('zg-trazo',[ps],'fuerte',3);
    };
    lienzo.onpointerup=e=>{
      if(gesto?.id!==e.pointerId)return;
      const {ps}=gesto;gesto=null;
      try{
        const m=M.dist(v.map.unproject([0,0]).toArray(),v.map.unproject([2,0]).toArray());
        borrador=manoAlzada(ps,m);
        modo(false);
      }catch(error){pintar();v.aviso(error.message)}
    };
    lienzo.onlostpointercapture=()=>{if(gesto){gesto=null;pintar()}};
    function pintar(){
      marcas.forEach(m=>m.remove());marcas=[];
      lienzo.hidden=panel.hidden||!dibujando||!libre;
      if(lienzo.hidden)gesto=null;
      if(panel.hidden)return;
      const contornos=zona.terrenos.filter((_,i)=>i!==editando).map(t=>[...t.ps,t.ps[0]]);
      v.lineas('zg-limites',contornos,'fuerte',2,true);
      v.lineas('zg-vias',vias.map(c=>c.coords),'azul',4);
      v.lineas('zg-trazo',borrador.length>2?[borrador.concat([borrador[0]])]:[borrador],'fuerte',3);
      if(!libre)borrador.forEach((p,i)=>marcas.push(v.marca(p,String(i+1),'Mover esquina','var(--rt-fuerte)',null,n=>{
        if(!ocupado)borrador[i]=n;pintar();
      })));
      if(borrador.length>10)marcas.forEach(m=>m.getElement().classList.add('zg-vertice'));
      const metros=vias.reduce((s,c)=>s+Z.longitud(c.coords),0);
      q('#zg-titulo').textContent=dibujando?'Delimitar terreno':'Ajustar calles';
      q('#zg-ayuda').textContent=dibujando?'Marca las esquinas en orden. Puedes arrastrarlas. Al detectar las calles se cerrará el contorno.':'En azul, los tramos incluidos. Pulsa una calle para añadirla o quitarla entre cruces, también fuera del terreno.';
      const n=zona.terrenos.length;
      q('#zg-resumen').textContent=vias.length?(n?n+(n===1?' terreno':' terrenos')+' · ':'')+vias.length+(vias.length===1?' tramo':' tramos')+' · '+Z.distancia(metros):'';
      v.info(dibujando?(borrador.length?borrador.length+' esquinas':'Marca la primera esquina'):vias.length?Z.distancia(metros)+' de calles':'Pulsa una calle para añadirla');
      if(dibujando&&libre){
        q('#zg-ayuda').textContent='Arrastra sobre el mapa para dibujar el contorno. Al soltar, podrás ajustar las esquinas.';
        v.info(borrador.length?'Dibuja para sustituir este contorno':'Dibuja el perímetro de la zona');
      }
      botones();
    }
    function actualizar(nueva){
      if(nueva){
        historial.push(zona);if(historial.length>50)historial.shift();
        zona=nueva;cambios=true;
      }
      vias=reunir(zona);
      const terrenos=q('#zg-terrenos div');terrenos.replaceChildren();
      for(const [i,t] of zona.terrenos.entries()){
        const fila=document.createElement('div');fila.className='rt-row';
        fila.innerHTML='<button class="btn btn-outline">Editar '+(i+1)+'</button><button class="btn btn-outline">Quitar terreno</button>';
        fila.firstChild.onclick=()=>{
          if(ocupado)return;
          borrador=t.ps.slice();editando=i;dibujando=true;
          v.aviso('');pintar();v.encuadrar(t.ps);v.panel.scrollTop=0;
        };
        fila.lastChild.onclick=()=>{
          if(!ocupado)actualizar({...zona,terrenos:zona.terrenos.filter(c=>c!==t)});
        };
        terrenos.append(fila);
      }
      const calles=q('#zg-calles');calles.replaceChildren();
      const grupos=new Map();
      for(const via of vias){
        const titulo=via.nombre||'Sin nombre';
        if(!grupos.has(titulo))grupos.set(titulo,[]);
        grupos.get(titulo).push(via.coords);
      }
      for(const [t,g] of [...grupos].sort(([a],[b])=>a.localeCompare(b,'es'))){
        const b=document.createElement('button');b.className='btn btn-outline rt-item';
        b.textContent=t+' · '+Z.distancia(g.reduce((s,l)=>s+Z.longitud(l),0));
        b.onclick=()=>v.encuadrar(g.flat());calles.append(b);
      }
      pintar();
    }
    async function consultar(b,fn){
      if(ocupado)return;
      ocupado=true;botones();v.aviso('');
      try{
        const calles=await window.api.callesZona(b);
        if(v.d.open&&activo())fn(calles);
      }catch(e){v.aviso(e.message.split('Error: ').at(-1))}
      finally{ocupado=false;botones()}
    }
    function click(p){
      if(panel.hidden||ocupado||libre||q('#zg-guardar').dataset.ocupado)return;
      v.aviso('');
      if(dibujando){
        if(borrador.length>=64)return v.aviso('Máximo de 64 esquinas');
        borrador.push(p);pintar();return;
      }
      const [x,y]=p;
      consultar([x-.00035,y-.0003,x+.00035,y+.0003],calles=>{
        let mejor,distancia=20;
        for(const c of calles)for(let i=1;i<c.coords.length;i++){
          const d=M.segmento(p,c.coords[i-1],c.coords[i]);
          if(d<distancia){mejor=c;distancia=d}
        }
        if(!mejor||Z.longitud(mejor.coords)<5)return v.aviso('Acerca el mapa y pulsa sobre una calle apta para coche.');
        const id=mejor.id;
        const incluida=vias.some(c=>c.id===id&&c.coords.some((b,i)=>i&&M.segmento(p,c.coords[i-1],b)<=distancia+1));
        const extras=zona.extras.filter(c=>c.id!==id),omitidas=zona.omitidas.filter(x=>x!==id);
        if(incluida)omitidas.push(id);
        else if(!zona.omitidas.includes(id)||!zona.terrenos.some(t=>t.calles.some(c=>c.id===id)))extras.push(mejor);
        actualizar({...zona,extras,omitidas});
        v.info((incluida?'Quitado':'Añadido')+' · '+(mejor.nombre||'Tramo sin nombre'));
      });
    }
    boton('#zg-cerrar',()=>{
      comprobar(borrador);
      return consultar(limites(borrador),calles=>{
        const ps=borrador;
        const terreno={ps,calles:calles.filter(c=>recortar(c.coords,[ps]).length)};
        if(!terreno.calles.length)return v.aviso('No hay calles aptas en el terreno. Ajusta las esquinas o añade calles sueltas.');
        const terrenos=zona.terrenos.slice();
        terrenos[editando<0?terrenos.length:editando]=terreno;
        borrador=[];dibujando=false;editando=-1;libre=false;
        actualizar({...zona,terrenos});
      });
    });
    q('#zg-cancelar').onclick=()=>{borrador=[];dibujando=false;editando=-1;v.aviso('');modo(false)};
    q('#zg-dibujar').onclick=()=>{dibujando=true;v.aviso('');pintar()};
    q('#zg-atras').onclick=()=>{
      v.aviso('');
      if(dibujando){borrador.pop();pintar()}
      else if(historial.length){zona=historial.pop();cambios=true;actualizar()}
    };
    let id='';
    function abrir(){
      id=lista.value;
      const z=guardadas.find(g=>g.id===id);
      zona=z?.zona||vacia();nombre.value=z?.nombre||'';
      cambios=false;historial.length=0;borrador=[];dibujando=!z;editando=-1;
      v.aviso('');modo(false);actualizar();if(z)v.encuadrar(vias.flatMap(c=>c.coords));
    };
    // El diálogo de rutas está en la capa superior. Preguntar dentro del propio diálogo.
    const aviso=document.createElement('div');aviso.hidden=true;
    aviso.innerHTML='<p>Hay cambios en la zona sin guardar.</p><div class="rt-row"><button class="btn btn-outline">Descartar</button><button class="btn btn-primary">Seguir editando</button></div>';
    panel.prepend(aviso);
    function confirmar(accion){
      if(ocupado)return;
      if(!cambios&&!borrador.length)return accion();
      if(panel.hidden)cambiar('zonas');
      aviso.hidden=false;v.panel.scrollTop=0;
      const [descartar,seguir]=aviso.querySelectorAll('button');
      descartar.onclick=()=>{aviso.hidden=true;accion()};
      seguir.onclick=()=>{aviso.hidden=true};
      seguir.focus();
    }
    lista.onchange=()=>{
      const elegido=lista.value;lista.value=id;
      confirmar(()=>{lista.value=elegido;abrir()});
    };
    q('.rt-cab button').onclick=()=>confirmar(()=>v.d.close());
    v.d.addEventListener('cancel',e=>{e.preventDefault();confirmar(()=>v.d.close())});
    nombre.oninput=()=>{cambios=true;botones()};
    boton('#zg-guardar',async()=>{
      await carga;
      if(lista.disabled)throw Error('No se pudieron leer las zonas');
      const z={nombre:datos().nombre,id:id||crypto.randomUUID(),zona,sello:crypto.randomUUID()};
      if(guardadas.some(g=>g.id!==id&&g.nombre.toLowerCase()===z.nombre.toLowerCase()))throw Error('Ya hay una zona con este nombre');
      const nuevas=[...guardadas.filter(g=>g.id!==id),z];
      ocupado=true;nombre.disabled=true;botones();
      try{await db.poner('meta','zonasGPS',nuevas)}
      finally{ocupado=false;nombre.disabled=false;botones()}
      guardadas=nuevas;
      if(!id)lista.add(new Option(z.nombre,z.id));
      id=lista.value=z.id;lista.selectedOptions[0].textContent=z.nombre;
      cambios=false;aviso.hidden=true;v.info('Zona guardada en este equipo');v.aviso('');
      q('#zg-sync').textContent='Enviando al móvil…';publicar();
    });
    boton('#zg-exportar',()=>{
      const z=datos(),a=document.createElement('a');
      a.href=URL.createObjectURL(new Blob([JSON.stringify(z)],{type:'application/octet-stream'}));
      a.download=z.nombre+'.aulazona';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
      v.info('Copia exportada');
    });
    v.d.addEventListener('rt-fin',botones);
    function cambiar(si){
      if(ocupado)return;
      turno++;limpiarAvance();
      panel.hidden=si!=='zonas';progreso.hidden=si!=='avance';q('#rt-editor').hidden=!!si;
      for(const [s,on] of [['#rt-zonas',!panel.hidden],['#rt-avance',!progreso.hidden],['#rt-itinerario',!si]]){
        q(s).classList.toggle('rt-on',on);q(s).setAttribute('aria-pressed',String(on));
      }
      v.aviso('');v.panel.scrollTop=0;pintar();
      if(panel.hidden)for(const k of ['zg-limites','zg-vias','zg-trazo'])if(v.map.getSource(k))v.lineas(k,[],'azul');
      if(!si)v.estado('Solo local');
      if(!panel.hidden){v.estado('Zonas GPS');publicar()}
      if(!progreso.hidden)carga.then(()=>{
        alumno.value=q('#rt-alumno').value||alumno.value;
        const anterior=selector.value;
        selector.replaceChildren(...guardadas.map(g=>new Option(g.nombre,g.id)));
        selector.value=id||anterior||guardadas[0]?.id||'';refrescar();
      });
    }
    return {activo,cambiar,click};
  }
  return {crear,comprobar,recortar,reunir,manoAlzada};
})();
if(typeof module!=='undefined')module.exports=EditorZonas;
if(typeof window!=='undefined'&&window.api?.syncZonas){
  const enviarZonas=async()=>{
    const uid=await window.api.cuentaRutas();
    if(uid&&uid!=='local')await SyncZonas.publicar(DatosRuta.para(uid),EditorZonas.reunir);
  };
  const reintentar=()=>enviarZonas().catch(()=>{});
  window.addEventListener('online',reintentar);
  setInterval(reintentar,60000);
  setTimeout(reintentar,5000);
}

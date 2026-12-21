// Editor compartido. Las calles se recortan antes de enviarlas al móvil.
const EditorZonas=(()=>{
  const M=typeof module==='undefined'?MotorRuta:require('./motor');
  const Z=typeof module==='undefined'?ZonasGPS:require('./zonas');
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
    if(ps.length<3)throw Error('Marca al menos 3 esquinas');
    let area=0;
    for(const [i,[a,b]] of lados.entries()){
      area+=a[0]*b[1]-b[0]*a[1];
      if(M.dist(a,b)<2)throw Error('Separa las esquinas al menos dos metros');
      for(let j=i+2;j<lados.length;j++){
        if(!i&&j===lados.length-1)continue;
        const [c,d]=lados[j];
        if(Math.max(a[0],b[0])<Math.min(c[0],d[0])||Math.min(a[0],b[0])>Math.max(c[0],d[0])||
           Math.max(a[1],b[1])<Math.min(c[1],d[1])||Math.min(a[1],b[1])>Math.max(c[1],d[1]))continue;
        if(cruce(a,b,c,d)!=null)throw Error('El contorno se cruza. Mueve las esquinas para corregirlo.');
      }
    }
    if(Math.abs(area)<1e-9)throw Error('Amplía el terreno');
  }
  function dentro(p,lados){
    let si=false;
    for(const [a,b] of lados){
      if(p[1]<Math.min(a[1],b[1])-.000001||p[1]>Math.max(a[1],b[1])+.000001)continue;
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
    const esquinas=M.simplificar(ps,Math.max(2,tolerancia));
    comprobar(esquinas);
    return esquinas;
  }
  async function locales(db,guardadas){
    const registros=[];
    for(const z of guardadas||await db.leer('meta','zonasGPSMovil')||[]){
      const datos=Z.validar({tipo:'zonaGPS',version:1,nombre:z.nombre,vias:reunir(z.zona)});
      const id=await SyncZonas.version(z.id,datos);
      registros.push({id,claveOrigen:'gps.z.'+z.id,tipo:'zonaGPS',portatil:true,updated_at:z.fecha||'',contornos:z.zona.terrenos.map(t=>t.ps),datos:{...datos,idZona:id}});
      for(const ant of z.anteriores||[])if(ant.id!==id)registros.push({...ant,archivada:true});
    }
    return registros;
  }
  function crear(v,db,alumnos,{nombres=[],movil=false,leerZonas,leerSesiones,vigente=()=>true}={}){
    const {q,boton}=v,panel=q('#rt-editor-zonas');
    panel.innerHTML=`<details id="zg-asistente"><summary>Usar mis zonas de prácticas</summary>
      <label>Localidad<select id="zg-ciudad"><option value="">Ourense y Xinzo</option><option>Ourense</option><option>Xinzo de Limia</option></select></label>
      <p>Los límites son aproximados. Revísalos antes de guardar. Puedes mover las esquinas o dibujar desde cero.</p>
      <label>Buscar entre mis zonas<input type="search" id="zg-filtro" placeholder="Nombre en Ajustes"></label>
      <div id="zg-sugeridas" data-rapido></div>
      <label>Otros barrios y lugares<select id="zg-barrio"></select></label>
      <button class="btn btn-outline rt-item" id="zg-proponer">Ver propuesta</button>
      <small>© OpenStreetMap · ODbL</small></details>
      <label>Zona guardada<select id="zg-lista"><option value="">Nueva zona</option></select></label>
      <label>Nombre de la zona<input id="zg-nombre" placeholder="Ej. A Ponte" maxlength="80"></label>
      <h3 id="zg-titulo">Delimitar terreno</h3>
      <div id="zg-forma" class="rt-row"><button class="btn btn-outline rt-on" aria-pressed="true" id="zg-puntos">Por puntos</button><button class="btn btn-outline" aria-pressed="false" id="zg-libre">Mano alzada</button></div>
      <p id="zg-ayuda"></p>
      <div class="rt-row"><button class="btn btn-outline" id="zg-dibujar">Añadir terreno</button><button class="btn btn-outline" id="zg-atras">Deshacer</button></div>
      <div class="rt-row" id="zg-acciones"><button class="btn btn-outline" id="zg-cancelar">Cancelar</button><button class="btn btn-primary" id="zg-cerrar">Detectar calles</button></div>
      <div id="zg-resumen"></div>
      <div class="rt-row"><button class="btn btn-primary" id="zg-guardar">Guardar zona</button><button class="btn btn-outline" id="zg-exportar">Exportar copia</button></div>
      <button class="btn btn-outline rt-item" id="zg-compartir" hidden>Compartir con la autoescuela</button>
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
      <button class="btn btn-outline rt-item" id="zg-actualizar">Actualizar zonas</button>
      <p id="zg-descarga" role="status"></p>
      <label>Mostrar<select id="zg-capa"><option value="progreso">Completado</option><option value="frecuencia">Frecuencia</option><option value="pendientes">Solo pendientes</option></select></label>
      <label id="zg-bordes" hidden><input type="checkbox" checked> Ver límites guardados aquí</label>
      <details id="zg-comparacion"><summary>Comparar con otro alumno</summary><select aria-label="Segundo alumno" id="zg-otro"></select><p id="zg-comparado"></p></details>
      <div id="zg-resultado"></div><p id="zg-estado"></p><div id="zg-pendientes" data-rapido></div>`;
    panel.after(progreso);
    const alumno=q('#zg-alumno'),selector=q('#zg-zona');
    let cargandoProgreso=false;
    const disponible=a=>!a.deleted&&!a.anonimizado_en&&!a.nombre?.startsWith('Alumno anonimizado');
    function actualizarAlumnos(lista){
      alumnos=lista;
      const opciones=alumnos.filter(disponible);
      const vacio=movil&&!opciones.length;
      let cambio=false;
      for(const campo of [alumno,q('#zg-otro')]){
        const anterior=campo.value;
        campo.replaceChildren(new Option(vacio?'Sin alumnos asignados':'Selecciona un alumno',''));
        for(const a of opciones)campo.add(new Option([a.nombre,a.apellidos,a.permiso].filter(Boolean).join(' · '),String(a.id)));
        campo.disabled=vacio;
        if(anterior&&opciones.some(a=>String(a.id)===anterior))campo.value=anterior;
        if(campo.value!==anterior)cambio=true;
      }
      if(movil)q('#zg-comparacion').hidden=opciones.length<2;
      if(!progreso.hidden&&!cargandoProgreso&&(cambio||!alumno.value))refrescar();
    }
    actualizarAlumnos(alumnos);
    if(movil){
      q('#zg-sync').textContent='Guarda una zona o elige una guardada para compartirla con otros dispositivos.';
      for(const campo of v.panel.querySelectorAll('select,input:not([type=checkbox])'))campo.classList.add('campo');
      for(const b of v.panel.querySelectorAll('.btn-outline,.btn-primary'))b.classList.add(b.classList.contains('btn-primary')?'btn-pri':'btn-sec');
    }
    const activo=()=>!panel.hidden||!progreso.hidden;
    const datos=()=>Z.validar({tipo:'zonaGPS',version:1,nombre:nombre.value,vias});
    const claveEdicion=movil?'zonasGPSMovil':'zonasGPS';
    const carga=db.leer('meta',claveEdicion).then(datos=>{
      guardadas=datos||[];
      for(const z of guardadas)lista.add(new Option(z.nombre,z.id));
      sugerencias();
    }).catch(()=>{lista.disabled=true;v.aviso('No se pudieron leer las zonas guardadas')});
    async function publicar(){
      await carga;
      if(movil)return;
      if(!guardadas.length)return;
      const el=q('#zg-sync');
      try{
        const ok=await SyncZonas.publicar(db,reunir);
        if(!ok){el.textContent='Guardada en este equipo. Inicia sesión para compartir con el móvil.';return}
        el.textContent='Sincronizada con la cuenta. Disponible en el móvil al conectarse.';
      }catch{el.textContent='Guardada aquí. Envío al móvil pendiente, se reintentará automáticamente.'}
    }
    const compartir=q('#zg-compartir'),mensaje=q('#zg-sync');
    async function estadoEnvio(){
      if(!movil)return;
      const z=guardadas.find(g=>g.id===id);
      compartir.hidden=true;
      if(!z){
        mensaje.textContent='Guarda una zona o elige una guardada para compartirla con otros dispositivos.';return;
      }
      const sello=z.sello||'inicial';
      const enviada=await db.leer('meta','gps.z.'+z.id)===sello;
      const pendiente=await db.leer('meta','compartirGPS:'+z.id)===sello;
      if(z!==guardadas.find(g=>g.id===id)||!vigente())return;
      compartir.hidden=enviada;
      compartir.textContent=pendiente?'Reintentar envío':'Compartir con la autoescuela';
      mensaje.textContent=enviada?'Zona compartida. Ya está disponible en los otros dispositivos.':
        pendiente?'Envío pendiente. Se reintentará con conexión y la web abierta.':
        'Zona guardada en este dispositivo. Al compartir se enviarán las calles y el progreso medido. El trazado GPS se queda aquí.';
      botones();
    }
    boton('#zg-compartir',async()=>{
      const z=guardadas.find(g=>g.id===id);
      if(!movil||!vigente()||!z||ocupado||dibujando||cambios)return;
      await db.poner('meta','compartirGPS:'+z.id,z.sello||'inicial');
      mensaje.textContent='Compartiendo zona…';
      let fallo;
      try{await SyncZonas.publicar(db,reunir,true)}catch(e){fallo=e}
      if(!vigente())return;
      await estadoEnvio();
      if(id===z.id&&fallo&&!compartir.hidden)mensaje.textContent=fallo.message+' · Envío pendiente.';
      if(!fallo)RutaMovil.sincronizar();
    });
    let turno=0,catalogo=[],ultimaVista=null;
    const rotulos=[];
    const porcentaje=r=>r.metros>0&&!r.porcentaje?'Menos del 1 %':r.porcentaje+' %';
    function borrarRotulos(){
      for(const m of rotulos)m.remove();
      rotulos.length=0;
    }
    function mostrarRotulos(){
      borrarRotulos();
      if(!ultimaVista||progreso.hidden||ultimaVista.porZona.size<2||v.map.getZoom()>15.4)return;
      const {clientWidth:w,clientHeight:h}=v.map.getContainer(),cajas=[];
      for(const [id,z] of ultimaVista.porZona){
        const {x,y}=v.map.project(z.centro);
        const ancho=Math.min(170,54+z.nombre.length*7);
        if(x<ancho/2||x>w-ancho/2||y<78||y>h-38||cajas.some(c=>Math.abs(x-c.x)<(ancho+c.ancho)/2+6&&Math.abs(y-c.y)<40))continue;
        const el=document.createElement('button');el.className='zg-localidad';el.dataset.rapido='';
        el.textContent=z.nombre+' · '+porcentaje(z);
        el.onclick=e=>{e.stopPropagation();selector.value=id;refrescar();v.panel.scrollTop=0};
        rotulos.push(new maplibregl.Marker({element:el}).setLngLat(z.centro).addTo(v.map));
        cajas.push({x,y,ancho});
      }
    }
    v.map.on('moveend',mostrarRotulos);
    v.map.once('remove',borrarRotulos);
    function contornos(){
      const colores=['#41d8ff','#ffc44c','#e49aff','#61e4bc','#ff9377'];
      const areas=catalogo.flatMap((z,i)=>z.archivada||(selector.value&&z.id!==selector.value)?[]:
        (z.contornos||[]).filter(ps=>ps.length>=3).map(ps=>({ps,color:colores[i%colores.length]})));
      q('#zg-bordes').hidden=!areas.length;
      v.superficies(q('#zg-bordes input').checked?areas:[]);
    }
    q('#zg-bordes input').onchange=contornos;
    const capas=['pendientes','hechas','pocas','medias','muchas','elegida'];
    function limpiarAvance(){
      borrarRotulos();
      if(v.map.getSource('zg-perimetros'))v.superficies([]);
      q('#zg-bordes').hidden=true;
      for(const k of capas)if(v.map.getSource('zg-'+k))v.lineas('zg-'+k,[],'verde');
      for(const k of ['resultado','estado','pendientes','comparado'])q('#zg-'+k).replaceChildren();
      ultimaVista=null;
    }
    function pintarProgreso(r,encuadrar){
      ultimaVista=r;
      contornos();
      const capa=q('#zg-capa').value,frecuencia=capa==='frecuencia';
      const grupos={pendientes:[],hechas:[],pocas:[],medias:[],muchas:[],elegida:[]};
      for(const t of r.tramos){
        if(!t.hecho)grupos.pendientes.push(t.coords);
        else if(capa!=='pendientes')grupos[frecuencia?(t.n<2?'pocas':t.n<5?'medias':'muchas'):'hechas'].push(t.coords);
      }
      const colores=['muted','verde','azul','fuerte','verde','rojo'];
      capas.forEach((k,i)=>v.lineas('zg-'+k,grupos[k],colores[i],i===0?3:5,i===0));
      v.info(r.porcentaje===100?'100 % · Completado':porcentaje(r)+' · Faltan '+Z.distancia(r.total-r.metros));
      if(encuadrar)v.encuadrar(r.tramos.flatMap(t=>t.coords));
      mostrarRotulos();
      const calles=[...r.calles.values()];
      const completas=calles.filter(c=>c.total-c.metros<.00001).length;
      const pendientes=calles.filter(c=>!c.metros).length;
      q('#zg-resultado').innerHTML=`<h3>${porcentaje(r)} recorrido</h3><div class="zg-barra"><i style="width:${r.metros&&r.total?Math.max(.5,r.metros/r.total*100):0}%"></i></div>
        <div class="zg-leyenda">${frecuencia?'<span class="zg-una">1</span><span class="zg-varias">2–4</span><span class="zg-cinco">5+</span><span>Pendiente</span>':capa==='pendientes'?'<span class="zg-resto">Pendiente</span>':'<span>Recorrido</span><span>Pendiente</span>'}</div>
        <p>${Z.distancia(r.metros)} de ${Z.distancia(r.total)} · ${r.practicas} ${r.practicas===1?'práctica':'prácticas'}</p>
        <div class="zg-cifras"><span><b>${completas}</b>Completas</span><span><b>${calles.length-completas-pendientes}</b>Parciales</span><span><b>${pendientes}</b>Pendientes</span></div>`;
      if(movil&&(r.recuperadas||!r.metros)){
        const nota=document.createElement('p');
        nota.id='zg-historial';
        nota.textContent=r.recuperadas?'Incluye una estimación a partir de '+r.recuperadas+(r.recuperadas===1?' recorrido anterior':' recorridos anteriores')+' de este dispositivo.':
          r.revisadas?'No se han podido confirmar calles en esta zona con los recorridos guardados aquí.':
          'Sin recorridos GPS de este alumno en este dispositivo. Consulta el mapa donde grabaste las prácticas.';
        q('#zg-resultado').append(nota);
      }
      const lista=q('#zg-pendientes');
      if(r.porZona.size>1){
        const detalle=document.createElement('details');
        detalle.innerHTML='<summary>Progreso por zona</summary>';
        for(const [id,z] of r.porZona){
          const b=document.createElement('button');
          b.className='btn rt-item '+(movil?'btn-sec':'btn-outline');
          b.textContent=porcentaje(z)+' · '+z.nombre+' · '+Z.distancia(z.total-z.metros)+' pendientes';
          b.onclick=()=>{selector.value=id;refrescar();v.panel.scrollTop=0};
          detalle.append(b);
        }
        q('#zg-resultado').append(detalle);
      }
      lista.innerHTML='<label>Buscar calle<input type="search" class="campo" placeholder="Nombre de la calle"></label><div></div>';
      const contenedor=lista.lastChild;
      calles.sort((a,b)=>a.max-b.max||a.nombre.localeCompare(b.nombre,'es'));
      const buscar=lista.querySelector('input');
      function filtrar(){
        contenedor.replaceChildren();
        const texto=BarriosGPS.normalizar(buscar.value);
        for(const c of calles){
          const falta=c.total-c.metros;
          if(capa==='pendientes'&&falta<.00001||!BarriosGPS.normalizar(c.nombre).includes(texto))continue;
          const b=document.createElement('button');b.className='btn '+(movil?'btn-sec':'btn-outline')+' rt-item zg-calle';
          const titulo=document.createElement('strong'),detalle=document.createElement('small');
          titulo.textContent=c.nombre;
          detalle.textContent=[falta<.00001?'Completa':Z.distancia(falta)+' pendientes',c.sesiones.size+' prácticas',
            frecuencia&&c.max?'Máx. por tramo '+c.max:'',c.ultima?c.ultima.split('-').reverse().join('/'):''].filter(Boolean).join(' · ');
          b.append(titulo,detalle);
          b.onclick=()=>{v.encuadrar(c.grupos.flat());v.lineas('zg-elegida',c.grupos,'rojo',5);v.info(c.nombre+' · '+Z.distancia(c.metros)+' de '+Z.distancia(c.total))};
          contenedor.append(b);
        }
        if(!contenedor.childElementCount)contenedor.textContent=texto?'Sin coincidencias':'No quedan calles pendientes';
      }
      buscar.oninput=filtrar;filtrar();
    }
    async function avance(encuadrar=true){
      if(progreso.hidden||cargandoProgreso||!v.d.open||!vigente())return;
      const n=++turno,aid=Number(alumno.value),otro=Number(q('#zg-otro').value);
      const actual=()=>turno===n&&vigente()&&v.d.open&&!progreso.hidden;
      if(encuadrar){limpiarAvance();v.aviso('')}
      if(!catalogo.some(z=>!z.archivada)||!aid){
        const elegida=catalogo.find(z=>!z.archivada&&z.id===selector.value);
        if(elegida){
          const lineas=elegida.datos.vias.map(via=>via.coords);
          v.lineas('zg-pendientes',lineas,'azul',4);v.encuadrar(lineas.flat());
          v.info(elegida.datos.nombre+' · Selecciona un alumno para ver su progreso');
          v.estado('Zona GPS');return;
        }
        v.info(!catalogo.some(z=>!z.archivada)?'Guarda una zona primero':alumno.options[0].text);
        v.estado('Progreso');return;
      }
      const plazos=await db.leer('meta','plazos')||{};
      const valido=id=>alumnos.some(a=>a.id===id&&disponible(a))&&
        (!plazos[id]||plazos[id]>(movil?fechaLocal():hoyISO()));
      if(!actual())return;
      if(!valido(aid)){limpiarAvance();v.info('Progreso no disponible');return}
      const comparar=otro&&otro!==aid&&valido(otro);
      const leer=leerSesiones||(id=>SyncZonas.guardados(db,id));
      const pintarDatos=async()=>{
        const filas=await leer(aid),otras=comparar?await leer(otro):[];
        if(!actual())return;
        const resumir=registros=>ProgresoGPS.resumen(catalogo,movil?ProgresoGPS.recuperar(catalogo,registros):registros,selector.value);
        const r=resumir(filas);
        pintarProgreso(r,encuadrar);encuadrar=false;
        if(comparar){
          const b=resumir(otras);
          q('#zg-comparado').textContent=alumno.selectedOptions[0].text+' · '+porcentaje(r)+' frente a '+q('#zg-otro').selectedOptions[0].text+' · '+porcentaje(b)+(b.recuperadas?' (incluye estimaciones)':'');
        }else q('#zg-comparado').textContent=otro?'Elige otro alumno disponible':'';
      };
      if(encuadrar&&(movil||await db.leer('meta','consultadaGPS:'+aid)))await pintarDatos();
      if(!actual())return;
      const aviso=movil?'Pasadas locales. Las prácticas recibidas cuentan una vez por tramo.':'Frecuencia por prácticas con GPS. Cada práctica cuenta una vez por tramo.';
      try{
        const actualizar=id=>SyncZonas.avances(db,id,movil?undefined:SyncZonas.enviar);
        const cambio=await actualizar(aid);
        const cambioOtro=comparar&&await actualizar(otro);
        await db.poner('meta','consultadaGPS:'+aid,Date.now());
        if(!actual())return;
        if(cambio||cambioOtro||!ultimaVista)await pintarDatos();
        if(actual()){v.estado('Sincronizado');q('#zg-estado').textContent=aviso}
      }catch{
        if(!actual())return;
        v.estado('Sin conexión');
        if(!ultimaVista)v.info('Pendiente de recibir el progreso');
        q('#zg-estado').textContent='Sin actualizar. '+aviso;
      }
    }
    const refrescar=()=>avance().catch(()=>v.aviso('No se pudo consultar la zona'));
    alumno.onchange=selector.onchange=q('#zg-otro').onchange=refrescar;
    q('#zg-capa').onchange=()=>{if(ultimaVista)pintarProgreso(ultimaVista,false)};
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
      compartir.disabled=!!compartir.dataset.ocupado||ocupado||dibujando||cambios||!id;
      q('#zg-cancelar').disabled=ocupado;
      q('#zg-detalle').hidden=!vias.length||dibujando;
      q('#zg-terrenos').hidden=!zona.terrenos.length||dibujando;
      q('#zg-dibujar').disabled=ocupado;
      if(!movil)q('#rt-itinerario').disabled=ocupado;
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
      if(M.dist(ps.at(-1),p)<2)return;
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
      // Reutilizar los tiradores al añadir o arrastrar esquinas en contornos grandes.
      const visibles=panel.hidden||libre?0:borrador.length;
      while(marcas.length>visibles)marcas.pop().remove();
      lienzo.hidden=panel.hidden||!dibujando||!libre;
      if(lienzo.hidden)gesto=null;
      if(panel.hidden)return;
      const contornos=zona.terrenos.filter((_,i)=>i!==editando).map(t=>[...t.ps,t.ps[0]]);
      v.lineas('zg-limites',contornos,'fuerte',3,true);
      v.lineas('zg-vias',vias.map(c=>c.coords),'azul',4);
      v.lineas('zg-trazo',borrador.length>2?[borrador.concat([borrador[0]])]:[borrador],'fuerte',3);
      if(!libre)borrador.forEach((p,i)=>{
        if(!marcas[i])marcas.push(v.marca(p,String(i+1),'Mover esquina','var(--rt-fuerte)',null,n=>{
          if(!ocupado)borrador[i]=n;pintar();
        }));
        const m=marcas[i];
        if(m.punto!==p){m.setLngLat(p);m.punto=p}
        m.getElement().classList.toggle('zg-vertice',borrador.length>10);
      });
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
        const calles=await (movil?BarriosGPS.calles(b):window.api.callesZona(b));
        if(v.d.open&&activo())fn(calles);
      }catch(e){v.aviso(e.message.split('Error: ').at(-1))}
      finally{ocupado=false;botones()}
    }
    function click(p){
      if(panel.hidden||ocupado||libre||q('#zg-guardar').dataset.ocupado)return;
      v.aviso('');
      if(dibujando){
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
    let id='',etiqueta='';
    function abrir(){
      id=lista.value;
      const z=guardadas.find(g=>g.id===id);
      etiqueta=z?.etiqueta||z?.nombre||'';
      zona=z?.zona||vacia();nombre.value=z?.nombre||'';
      cambios=false;historial.length=0;borrador=[];dibujando=!z;editando=-1;
      v.aviso('');modo(false);actualizar();if(z)v.encuadrar(vias.flatMap(c=>c.coords));
      estadoEnvio().catch(()=>v.aviso('No se pudo consultar el envío'));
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
    const asistente=q('#zg-asistente'),localidad=q('#zg-ciudad'),barrio=q('#zg-barrio');
    let barrios=[];
    function propuesta(texto,b,existente){
      confirmar(()=>{
        lista.value=existente?.id||'';abrir();
        asistente.open=false;v.panel.scrollTop=0;
        if(existente)return;
        etiqueta=texto;nombre.value=texto;cambios=true;
        if(b){
          borrador=BarriosGPS.contorno(b);
          v.encuadrar(borrador);
        }else if(localidad.value){
          v.encuadrar(BarriosGPS.catalogo(localidad.value).map(c=>[c.x,c.y]));
        }
        pintar();
        if(b)v.info('Propuesta · Ajusta las esquinas y pulsa Detectar calles');
        else v.info('Dibuja el límite o pulsa Cancelar para elegir calles sueltas');
      });
    }
    function sugerencias(){
      const lista=q('#zg-sugeridas'),B=BarriosGPS;
      lista.replaceChildren();
      const existentes=t=>guardadas.find(z=>[z.nombre,z.etiqueta].some(s=>s&&B.normalizar(s)===B.normalizar(t)));
      barrios=B.catalogo(localidad.value);
      barrio.replaceChildren(...barrios.map((b,i)=>new Option(b.nombre+' · '+b.ciudad,i)));
      const filtro=B.normalizar(q('#zg-filtro').value);
      q('#zg-filtro').parentElement.hidden=nombres.length<6;
      for(const texto of nombres){
        if(!B.normalizar(texto).includes(filtro))continue;
        const guardada=existentes(texto);
        const opciones=guardada?[]:B.buscar(texto,localidad.value);
        const fila=document.createElement('div'),titulo=document.createElement('strong');
        titulo.textContent=texto;fila.append(titulo);lista.append(fila);
        const accion=(t,b)=>{
          const boton=document.createElement('button');
          boton.className='btn btn-outline';boton.textContent=t;
          boton.onclick=()=>propuesta(texto,b,guardada);fila.append(boton);
        };
        if(guardada)accion('Editar guardada');
        else{
          for(const b of opciones)accion('Proponer · '+(b.radio?b.nombre:b.ciudad),b);
          accion(opciones.length?'Dibujar a mano':'Por delimitar · Dibujar');
        }
      }
      if(!nombres.length)lista.textContent='Sin nombres en Ajustes. Elige un barrio o dibuja tu zona.';
      else if(!lista.childElementCount)lista.textContent='Sin coincidencias en tus zonas.';
    }
    localidad.onchange=sugerencias;
    q('#zg-filtro').oninput=sugerencias;
    q('#zg-proponer').onclick=()=>{
      const b=barrios[Number(barrio.value)];
      if(b)propuesta(b.nombre,b,guardadas.find(z=>z.nombre===b.nombre));
    };
    lista.onchange=()=>{
      const elegido=lista.value;lista.value=id;
      confirmar(()=>{lista.value=elegido;abrir()});
    };
    q('.rt-cab button').onclick=()=>confirmar(()=>v.d.close());
    v.d.addEventListener('cancel',e=>{e.preventDefault();confirmar(()=>v.d.close())});
    nombre.oninput=()=>{cambios=true;botones()};
    boton('#zg-guardar',async()=>{
      await carga;
      if(!vigente())throw Error('El perfil ha cambiado');
      if(lista.disabled)throw Error('No se pudieron leer las zonas');
      const z={nombre:datos().nombre,etiqueta:etiqueta||datos().nombre,id:id||crypto.randomUUID(),zona,sello:crypto.randomUUID(),fecha:new Date().toISOString()};
      if(guardadas.some(g=>g.id!==id&&g.nombre.toLowerCase()===z.nombre.toLowerCase()))throw Error('Ya hay una zona con este nombre');
      const anterior=guardadas.find(g=>g.id===id);
      if(anterior){
        const [previa]=await locales(db,[anterior]);
        const actual=await SyncZonas.version(id,datos());
        z.anteriores=(anterior.anteriores||[]).filter(a=>a.id!==actual&&a.id!==previa.id);
        if(actual!==previa.id)z.anteriores.push({id:previa.id,tipo:'zonaGPS',portatil:true,datos:previa.datos});
      }
      const nuevas=[...guardadas.filter(g=>g.id!==id),z];
      ocupado=true;nombre.disabled=true;botones();
      try{await db.poner('meta',claveEdicion,nuevas)}
      finally{ocupado=false;nombre.disabled=false;botones()}
      guardadas=nuevas;etiqueta=z.etiqueta;sugerencias();
      if(!id)lista.add(new Option(z.nombre,z.id));
      id=lista.value=z.id;lista.selectedOptions[0].textContent=z.nombre;
      cambios=false;aviso.hidden=true;v.info('Zona guardada en este equipo');v.aviso('');
      if(movil)await estadoEnvio();
      else{mensaje.textContent='Enviando al móvil…';publicar()}
    });
    boton('#zg-exportar',()=>{
      const z=datos(),a=document.createElement('a');
      a.href=URL.createObjectURL(new Blob([JSON.stringify(z)],{type:'application/octet-stream'}));
      a.download=z.nombre+'.aulazona';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),60000);
      v.info('Copia exportada');
    });
    v.d.addEventListener('rt-fin',botones);
    let lectura=0;
    async function mostrarCatalogo(inicio=false){
      const actual=++lectura;
      await carga;
      const zonas=leerZonas?await leerZonas():
        SyncZonas.combinar(await locales(db,guardadas),await SyncZonas.vigentes(db));
      if(actual!==lectura||progreso.hidden||!vigente()||!v.d.open)return;
      if(inicio||cargandoProgreso)alumno.value=q('#rt-alumno')?.value||alumno.value;
      cargandoProgreso=false;
      catalogo=zonas;
      const anterior=selector.value,activas=catalogo.filter(z=>!z.archivada);
      selector.replaceChildren(new Option('Todas las zonas',''),...activas.map(z=>new Option(z.datos.nombre,z.id)));
      selector.value=activas.some(z=>z.id===anterior)?anterior:'';
      refrescar();
    }
    const descarga=q('#zg-descarga');
    async function descargarZonas(){
      if(!vigente()||progreso.hidden)return;
      descarga.textContent='Buscando zonas compartidas…';
      try{
        const nuevas=await SyncZonas.catalogo(db,movil?undefined:SyncZonas.enviar);
        if(!vigente()||progreso.hidden)return;
        if(nuevas)await mostrarCatalogo();
        const n=(await SyncZonas.vigentes(db)).filter(z=>!z.archivada).length;
        descarga.textContent=n===1?'1 zona de la autoescuela disponible.':n+' zonas de la autoescuela disponibles.';
      }catch{descarga.textContent='Sin actualizar. Puedes usar las zonas guardadas aquí.'}
    }
    boton('#zg-actualizar',descargarZonas);
    v.d.addEventListener('zonas-gps',()=>{
      if(!vigente())return;
      if(!progreso.hidden)mostrarCatalogo().then(()=>{descarga.textContent='Zonas actualizadas.'}).catch(()=>{});
      if(!panel.hidden)estadoEnvio().catch(()=>{});
    });
    function cambiar(si){
      if(ocupado)return;
      turno++;limpiarAvance();
      panel.hidden=si!=='zonas';progreso.hidden=si!=='avance';
      if(!movil)q('#rt-editor').hidden=!!si;
      for(const [s,on] of [['#rt-zonas',!panel.hidden],['#rt-avance',!progreso.hidden],['#rt-itinerario',!si]]){
        if(q(s)){q(s).classList.toggle('rt-on',on);q(s).setAttribute('aria-pressed',String(on))}
      }
      v.aviso('');v.panel.scrollTop=0;pintar();
      if(panel.hidden)for(const k of ['zg-limites','zg-vias','zg-trazo'])if(v.map.getSource(k))v.lineas(k,[],'azul');
      if(!si)v.estado('Solo local');
      if(!panel.hidden){v.estado('Zonas GPS');publicar()}
      cargandoProgreso=!progreso.hidden;
      if(cargandoProgreso)mostrarCatalogo(true).then(descargarZonas).catch(()=>v.aviso('No se pudieron leer las zonas.'));
    }
    return {activo,cambiar,click,actualizarAlumnos};
  }
  return {crear,comprobar,recortar,reunir,manoAlzada,locales};
})();
if(typeof module!=='undefined')module.exports=EditorZonas;

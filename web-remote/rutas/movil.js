const PilotoMovil=(()=>{
  // Preferencia local por cuenta, perfil y navegador. No se guarda en la ficha.
  const clave=()=>cuentaActual()&&S.perfil?.id?'aula_piloto:'+cuentaActual()+':'+S.perfil.id:null;
  // Solo controla la interfaz del piloto. La cuenta compartida permite cambiar de perfil.
  let autorizado=null,motorMapa=null;
  function cargarMapa(){
    CortesGPS.preparar();
    if(typeof maplibregl!=='undefined')return Promise.resolve();
    if(!motorMapa)motorMapa=new Promise((ok,fallo)=>{
      const script=document.createElement('script');
      script.src='rutas/maplibre-gl.js?v=18';
      script.onload=()=>ok();
      script.onerror=()=>{motorMapa=null;script.remove();fallo(Error('Mapa no disponible'))};
      document.head.append(script);
    });
    return motorMapa;
  }
  const identidad=()=>clave()&&JSON.stringify([clave(),S.perfil.nombre]);
  const permitido=()=>!!autorizado&&autorizado===identidad();
  async function comprobarPerfil(){
    if(autorizado&&autorizado!==identidad())document.querySelector('#zg-alumno')?.closest('dialog.rt')?.close();
    autorizado=null;
    const perfil=identidad();
    if(!perfil||!globalThis.crypto?.subtle||RutaMovil!==PilotoMovil)return;
    try{
      const nombre=String(S.perfil.nombre).normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim().replace(/\s+/g,' ').toUpperCase();
      const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(nombre));
      const huella=Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
      if(perfil===identidad()&&huella==='7e9ef97b527f07a7f7ff17998c56a0e4c0d027b37ed2e45667e8a11cff6ef622')autorizado=perfil;
    }catch{}
  }
  function visible(){
    try{return permitido()&&localStorage.getItem(clave())==='1'}catch{return false}
  }
  function alternar(){
    if(!permitido())return;
    if(S.flujo?.gpsId||flujoActivo())return toast('Termina la práctica antes de cambiar este ajuste.');
    const activar=!visible();
    try{localStorage.setItem(clave(),activar?'1':'0')}catch{return toast('No se pudo guardar el ajuste en este dispositivo.')}
    if(activar)cargarMapa().catch(()=>toast('Conéctate antes de abrir el mapa por primera vez.'));
    if(S.iniciar){delete S.iniciar.plan;delete S.iniciar.sinGps}
    if(S.vista==='hoy')renderHoy();
    if(S.vista==='iniciar')renderIniciar();
    menuPerfil();
    toast(activar?'Rutas activadas en este dispositivo':'Rutas desactivadas');
  }
  window.addEventListener('storage',e=>{
    if((!e.key||e.key===clave())&&!visible()){
      if(S.flujo?.gpsId)parar(S.flujo);
      document.querySelector('dialog.rt')?.close();
      if(S.vista==='hoy')renderHoy();
    }
  });
  const gps=()=>Conduccion.gps();
  let ocupado=false,activo=null,ultimaLimpieza=null;
  function base(){
    const uid=cuentaActual();
    return DatosRuta.para(uid,async(cursor,filas)=>{
      if(!hayRed()||cuentaActual()!==uid)return null;
      const token=await tokenAcceso();
      if(cuentaActual()!==uid||uidDeToken(token)!==uid)return null;
      const url=SUPABASE_URL+'/rest/v1/rutas';
      const headers={apikey:SUPABASE_ANON_KEY,Authorization:'Bearer '+token,'Content-Type':'application/json'};
      if(filas.length){
        const r=await fetch(url+'?on_conflict=id',{method:'POST',headers:{...headers,Prefer:'resolution=merge-duplicates'},body:JSON.stringify(filas)});
        if(!r.ok)throw Error('Envío pendiente');
      }
      const r=await fetch(url+'?select=id,tipo,alumno_id,datos,updated_at,deleted,retirada,revision&revision=gt.'+cursor+'&order=revision&limit=100',{headers});
      if(!r.ok)throw Error('Rutas no disponibles');
      return r.json();
    });
  }
  let repetir=false;
  async function sincronizar(){
    if(!visible())return;
    if(ocupado){repetir=true;return}
    if(!cuentaActual())return;
    ocupado=true;
    const cuenta=cuentaActual();
    const estadoGPS=texto=>{
      const el=document.getElementById('rt-sync-gps');
      if(el&&visible()&&cuentaActual()===cuenta)el.textContent=texto;
    };
    try{
      const db=base();
      const dia=fechaLocal();
      if(S.alumnos?.length&&(ultimaLimpieza?.alumnos!==S.alumnos||ultimaLimpieza.dia!==dia||ultimaLimpieza.uid!==db.cuenta)){
        const alumnos=S.alumnos;
        await db.aplicarPlazos(alumnos,dia);
        ultimaLimpieza={alumnos,dia,uid:db.cuenta};
      }
      if(!hayRed()){estadoGPS('Sin conexión. El progreso se enviará al recuperar la red.');return}
      const alumnoId=S.vista==='iniciar'?S.iniciar?.alumno_id:S.flujo?.alumno_id;
      let pendiente=false;
      try{await SyncZonas.publicar(db,EditorZonas.reunir,true)}catch{pendiente=true}
      const nuevas=await SyncZonas.catalogo(db);
      if(!visible()||cuentaActual()!==db.cuenta)return;
      if(nuevas)document.querySelector('dialog.rt[open]')?.dispatchEvent(new Event('zonas-gps'));
      if(nuevas&&S.vista==='iniciar'&&S.iniciar)await preparar(S.iniciar,false);
      await SyncZonas.subir(db);
      if(alumnoId&&await SyncZonas.avances(db,alumnoId)&&S.vista==='iniciar'&&S.iniciar&&cuentaActual()===db.cuenta)await preparar(S.iniciar,false);
      estadoGPS(pendiente?'Hay zonas pendientes de compartir. Revisa Editar mapa.':'Zonas al día. El progreso se comparte al terminar la práctica.');
      if(!SINCRONIZAR_RUTAS)return;
      const lista=await db.sincronizar();
      if(lista&&db.cuenta===cuentaActual())await db.completarCalles();
    }catch{
      estadoGPS('Sincronización pendiente. Puedes usar las zonas guardadas. Se reintentará automáticamente.');
    }finally{ocupado=false;if(repetir){repetir=false;setTimeout(sincronizar,300)}}
  }
  async function visibles(db,alumnoId){
    const registros=await db.todos(),locales=new Set(registros.map(r=>ProgresoGPS.prefijo(r.id)));
    const remotas=await SyncZonas.guardados(db,alumnoId);
    const catalogo=await SyncZonas.vigentes(db),copias=await db.leer('meta','portatiles')||[];
    const ids=SyncZonas.equivalencias(catalogo,copias);
    for(const r of copias)if(ids.has(r.id))r.archivada=true;
    for(const r of registros)if(r.tipo==='sesion'){
      if(ids.has(r.datos.plan))r.datos.plan=ids.get(r.datos.plan);
      for(const z of r.datos.zonasLocales||[])if(ids.has(z.id))z.id=ids.get(z.id);
    }
    const propias=await EditorZonas.locales(db);
    return [...registros.filter(r=>!r.deleted&&!r.retirada),...copias,...SyncZonas.combinar(propias,catalogo),...remotas.filter(r=>!locales.has(ProgresoGPS.prefijo(r.id)))];
  }
  const corresponde=(r,id)=>r.portatil?(!r.datos.permiso||r.datos.permiso.toUpperCase()===alumno(id)?.permiso?.toUpperCase()):r.alumno_id===id;
  async function importar(f,db){
    if(f.size>4000000)throw Error();
    const contenido=JSON.parse(await f.text());
    if(contenido.tipo==='zonaGPS')return ZonaMovil.importar(contenido,db);
    const {version,nombre,permiso,ruta,paradas}=contenido;
    const texto=x=>typeof x==='string'&&x.length<=512;
    const coord=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&Math.abs(p[0])<=180&&Math.abs(p[1])<=85;
    if(version!==1||!texto(nombre)||!nombre.trim()||!texto(permiso)||!Array.isArray(paradas)||paradas.length<2||paradas.length>64||
      !paradas.every(p=>texto(p.nombre)&&Array.isArray(p.coords)&&p.coords.length&&p.coords.length<=64&&p.coords.every(coord)&&
        (!p.id||typeof p.id==='string'&&/^[a-f0-9-]{36}$/i.test(p.id)))||
      !Array.isArray(ruta.linea)||ruta.linea.length<2||ruta.linea.length>80000||!ruta.linea.every(coord)||
      !Number.isFinite(ruta.km)||ruta.km<0||!Number.isFinite(ruta.min)||ruta.min<0||
      !Array.isArray(ruta.giros)||!ruta.giros.every(g=>Number.isInteger(g.i)&&g.i>=0&&g.i<ruta.linea.length&&texto(g.texto)))throw Error();
    const lista=await db.leer('meta','portatiles')||[];
    const huella=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',await f.arrayBuffer()))).join('-');
    const existente=lista.find(r=>r.huella===huella);
    if(existente)return existente;
    for(const [i,p] of paradas.entries()){
      if(!p.id&&i>0&&i<paradas.length-1){
        p.id=crypto.randomUUID();
        if(p.nombre==='Mapa'||!p.nombre)p.nombre='Parada '+i;
      }
    }
    const r={huella,tipo:'asignacion',portatil:true,id:crypto.randomUUID(),updated_at:new Date().toISOString(),datos:{nombre,permiso,ruta,paradas}};
    await db.poner('meta','portatiles',[...lista,r]);
    return r;
  }
  async function preparar(I,consultar=true){
    if(!visible())return;
    const sel=document.getElementById('rt-asignada');if(!sel||!cuentaActual())return;
    CortesGPS.preparar();
    const db=base(),areas=await db.leer('meta','areas')||[];
    const datos=await visibles(db,I.alumno_id);
    if(consultar)sincronizar();
    const sesiones=datos.filter(r=>['sesion','avanceGPS'].includes(r.tipo)&&r.alumno_id===I.alumno_id).map(r=>r.datos);
    const lista=datos.filter(r=>r.tipo==='zonaGPS'&&!r.archivada||r.tipo==='asignacion'&&corresponde(r,I.alumno_id)&&
      (!r.datos.fecha||r.datos.fecha===fechaLocal())&&(!r.datos.profesor_id||r.datos.profesor_id===S.perfil?.id))
      .sort((a,b)=>Number(!!b.datos.fecha)-Number(!!a.datos.fecha)||(b.updated_at||'').localeCompare(a.updated_at||''));
    if(!sel.isConnected||!visible()||I!==S.iniciar)return;
    Trayectos.preparar(I,areas,sesiones);
    sel.options.length=1;
    for(const r of lista){
      const p=r.datos;
      if(r.tipo==='zonaGPS'){
        sel.add(new Option('Zona GPS · '+p.nombre,r.id));continue;
      }
      sel.add(new Option([p.hora,p.nombre,p.ruta.min+' min',p.ruta.linea.every(c=>MapaRuta.cubierto(c,areas))?'Mapa listo':'Falta mapa'].filter(Boolean).join(' · '),r.id));
    }
    sel.value=I.plan&&lista.some(r=>r.id===I.plan)?I.plan:I.plan==null?lista.find(r=>!r.portatil)?.id||'':'';I.plan=sel.value;
    const detalle=document.getElementById('rt-resumen');
    const actualizar=()=>{
      I.plan=sel.value;
      const p=lista.find(r=>r.id===I.plan)?.datos;
      if(!detalle)return;
      detalle.replaceChildren();
      if(!p){
        if(lista.some(r=>r.tipo==='zonaGPS'))detalle.textContent='Con GPS se registran todas las zonas por las que pases.';
        return;
      }
      if(p.tipo==='zonaGPS'){
        const {porcentaje,total}=ZonaMovil.previa(p,I.plan,sesiones);
        const listo=p.vias.every(c=>c.coords.every(x=>MapaRuta.cubierto(x,areas)));
        detalle.textContent=porcentaje+' % recorrido · '+ZonasGPS.distancia(total)+(listo?'':p.entorno?' · Plano incluido':' · Mapa incompleto');
        const nota=document.createElement('small');
        nota.textContent=(p.entorno?'El progreso se comparte con el ordenador al terminar.':'Copia local de este dispositivo.')+' Para marcar calles, activa el GPS.';
        detalle.append(nota);return;
      }
      const disponible=I.n_clases*durClase();
      const aviso=document.createElement('span');
      const exceso=p.ruta.min>disponible;
      const cubierto=p.ruta.linea.every(c=>MapaRuta.cubierto(c,areas));
      aviso.className='pill '+(exceso||!cubierto?'pill-warn':'pill-ok');
      aviso.textContent=exceso?'Excede la clase':cubierto?'Mapa listo':'Mapa incompleto';
      const txt=document.createElement('span');
      txt.textContent=p.ruta.km.toFixed(1)+' km · '+p.ruta.min+' de '+Math.round(disponible)+' min';
      detalle.append(aviso,txt);
      const unicos=new Map(p.paradas.filter(x=>x.id).map(x=>[x.id,x]));
      const estados=[...unicos.values()].map(x=>MotorRuta.estado(x,sesiones));
      if(estados.length){
        const estado=document.createElement('small');
        estado.textContent=['Reforzar','Pendiente','Visitado','Dominado'].map(t=>{
          const n=estados.filter(e=>e.estado===t).length;
          return n?t+' · '+n:'';
        }).filter(Boolean).join('   /   ');
        detalle.append(estado);
      }
    };
    sel.onchange=actualizar;actualizar();
  }
  function iniciar(F,I){
    if(!visible())return;
    if(!F||F.gpsId||I.tipo==='pista'||F.tipo==='pista'||((!gps()||I.sinGps)&&!I.plan))return;
    F.trayecto=I.sinGps?null:I.trayecto||null;
    F.plan=I.plan||'';F.gpsId=crypto.randomUUID();F.gpsCuenta=cuentaActual();F.sinGps=!!I.sinGps;
    F.cortes=[];F.ocultaciones=[];guardarFlujo();reanudar(F);
  }
  async function reanudar(F){
    if(!visible())return;
    if(!F?.gpsId||F.cancelada||F.sinGps||F.pausada_ms||F.cerrada||F.gpsCuenta!==cuentaActual())return;
    Conduccion.mantener(true);
    if(!gps())return;
    if(activo===F.gpsId)return;
    activo=F.gpsId;
    try{
      await gps().iniciar({id:F.gpsId});
      if(F!==S.flujo||F.cerrada||F.pausada_ms||F.cancelada)parar(F);
    }catch{activo=null;toast('GPS no disponible. Revisa los permisos de ubicación.',5000)}
  }
  async function parar(F,borrar=false){
    if(!F?.gpsId||!gps())return;
    if(activo===F.gpsId||!activo){
      activo=null;Conduccion.mantener(false);
      try{await gps().detener()}catch{toast('Revisa si el GPS se ha detenido.')}
    }
    if(borrar&&F.gpsCuenta===cuentaActual())await gps().leer({id:F.gpsId,borrar:true}).catch(()=>toast('No se pudo limpiar el GPS temporal.'));
  }
  async function leer(F){
    if(F.gpsCuenta!==cuentaActual()||!gps())return [];
    return (await gps().leer({id:F.gpsId})).puntos;
  }
  function puntosDe(datos,F,tramos=[],visitas=[]){
    const permiso=alumno(F.alumno_id)?.permiso;
    const puntos=new Map();
    for(const r of datos){
      if(r.tipo==='punto'&&(!r.datos.permiso||r.datos.permiso===permiso)){
        puntos.set(r.id,{...r.datos,id:r.id});
      }
      // En la tablet sin nube también se conocen los objetivos de las rutas importadas.
      if(r.tipo!=='asignacion'||!r.portatil||!corresponde(r,F.alumno_id))continue;
      for(const p of r.datos.paradas){
        if(!p.id||puntos.has(p.id))continue;
        if(visitas.includes(p.id)||r.id===F.plan||tramos.some(t=>MotorRuta.paso(t,p)))puntos.set(p.id,p);
      }
    }
    return [...puntos.values()];
  }
  const cerrando=new Map();
  function finalizar(F,revisar=true){
    if(!F?.gpsId)return;
    if(!cerrando.has(F.gpsId))cerrando.set(F.gpsId,guardarRecorrido(F,revisar).finally(()=>cerrando.delete(F.gpsId)));
    return cerrando.get(F.gpsId);
  }
  async function guardarRecorrido(F,revisar){
    if(!visible()||!F)return;
    if(!F.gpsId||F.gpsCuenta!==cuentaActual())return;
    try{
      await parar(F);
      if(F.gpsCuenta!==cuentaActual()||!visible())return;
      const db=base(),datos=await visibles(db);
      if(await db.leer('registros',F.gpsId)){
        await parar(F,true);
        return;
      }
      const tramos=MotorRuta.tramos(await leer(F),F.cortes);
      const puntos=puntosDe(datos,F,tramos);
      const asignada=datos.find(r=>r.id===F.plan&&corresponde(r,F.alumno_id));
      for(const p of asignada?.datos.paradas||[])if(p.id&&!puntos.some(x=>x.id===p.id))puntos.push(p);
      const visitas=puntos.filter(p=>tramos.some(t=>MotorRuta.paso(t,p))).map(p=>p.id);
      const sesion={inicio:F.inicio_ms,fecha:F.fecha,profesor_id:F.profesor_id,practicas:F.practica_ids||[F.practica_id].filter(Boolean),cid:F.cid||null,
        extremosGPS:CortesGPS.extremos(tramos,F),
        plan:F.plan,tramos:tramos.map(t=>MotorRuta.simplificar(t)),visitas,marcas:{},calles:[],faltanCalles:true};
      if(asignada?.tipo==='zonaGPS'){
        const motor=ZonasGPS.seguimiento(asignada.datos);
        const medidas=tramos.map(motor.medir);
        sesion.cobertura=medidas.map(m=>m.cobertura);
        sesion.pasadas=medidas.map(m=>m.pasadas);
        sesion.zonaGPS=asignada.datos.nombre;
      }
      const zonas=datos.filter(z=>z.tipo==='zonaGPS'&&!z.archivada&&z.id!==F.plan&&corresponde(z,F.alumno_id));
      sesion.zonasLocales=ProgresoGPS.medir(zonas,tramos);
      const area=F.trayecto&&tramos.length&&(await db.leer('meta','areas'))?.find(a=>a.trayecto?.id===F.trayecto.id);
      if(area&&tramos.some(g=>g.some(p=>MapaRuta.cubierto(p,[area])))){
        const clasificar=await Trayectos.motor(db,F.trayecto);
        sesion.trayecto=F.trayecto;
        sesion.desglose=tramos.map(g=>Trayectos.medir(g,clasificar));
      }
      if(!sesion.tramos.length&&!F.plan&&!puntos.length){await parar(F,true);return}
      await db.guardar('sesion',sesion,F.alumno_id,F.gpsId);
      await parar(F,true);sincronizar();
      if(revisar&&F===S.flujo)await abrir(F,true);
    }catch(e){toast('No se pudo completar el recorrido. Revisa el almacenamiento y la ubicación.',5000)}
  }
  async function asociar(op,json){
    if(!visible())return;
    if(!json?.practica_ids?.length||op.uid!==cuentaActual())return;
    const db=base();
    const r=(await visibles(db)).find(r=>r.tipo==='sesion'&&(op.cuerpo.cid?r.datos.cid===op.cuerpo.cid:r.datos.practicas.includes(op.cuerpo.practica_id)));
    if(r){r.datos.practicas=json.practica_ids;await db.guardar('sesion',r.datos,r.alumno_id,r.id);sincronizar()}
  }
  async function integrar(F,contenedor){
    try{await abrir(F,false,contenedor)}catch{contenedor.querySelector('dialog.rt')?.close()}
    if(!contenedor.isConnected||contenedor.querySelector('dialog[open]'))return;
    const b=document.createElement('button');
    b.className='btn btn-sec-osc';b.textContent='Mapa no disponible · Reintentar';
    b.onclick=()=>{b.disabled=true;integrar(F,contenedor)};
    contenedor.replaceChildren(b);
  }
  function controlesMapa(v){
    const ampliar=v.q('.rt-cab button');
    const centrar=document.createElement('button');
    centrar.className='rt-centrar';
    centrar.setAttribute('aria-label','Centrar en mi posición');
    centrar.innerHTML='<svg class="ic" width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2" fill="currentColor"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/></svg>';
    centrar.onclick=()=>v.q('#rt-centro').click();
    v.q('.rt-mapa').append(centrar);
    ampliar.className='rt-ampliar';
    ampliar.dataset.rapido='';
    const ajustar=grande=>{
      v.d.classList.toggle('rt-detalle',grande);
      ampliar.setAttribute('aria-expanded',String(grande));
      ampliar.setAttribute('aria-label',grande?'Reducir mapa':'Ampliar mapa y ver controles');
      ampliar.innerHTML=grande?'Reducir':'<svg class="ic" width="21" height="21" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5"/></svg>';
    };
    ajustar(false);
    ampliar.onclick=()=>{
      const grande=!v.d.classList.contains('rt-detalle');
      ajustar(grande);
      const curso=v.d.closest('#v-curso');
      curso.scrollTop=grande?curso.scrollTop+v.d.getBoundingClientRect().top-curso.getBoundingClientRect().top:0;
    };
  }
  async function abrir(F=null,revision=false,contenedor=null){
    if(!visible())return;
    const db=base();
    let datos;
    try{datos=await visibles(db,F?.alumno_id||S.iniciar?.alumno_id)}catch{toast('El navegador no pudo abrir el almacenamiento de rutas. Comprueba el espacio disponible.');return}
    if(F&&F.gpsCuenta!==db.cuenta)return;
    if(db.cuenta!==cuentaActual()||!visible())return;
    try{await cargarMapa()}catch{toast('El mapa no está disponible. Conéctate y vuelve a abrirlo.',5000);return}
    if(!visible()||cuentaActual()!==db.cuenta)return;
    if(contenedor&&(!contenedor.isConnected||F!==S.flujo||S.vista!=='curso'||F.cerrada||F.cancelada))return;
    const v=VistaRuta.ventana(revision?'Revisar recorrido':F?'En ruta':'Rutas y mapas',db,contenedor);
    if(!v)return;
    const plan=datos.find(r=>['asignacion','zonaGPS'].includes(r.tipo)&&r.id===F?.plan&&corresponde(r,F.alumno_id))?.datos;
    const previa=revision?datos.find(r=>r.id===F.gpsId)?.datos:null;
    const puntos=F?puntosDe(datos,F,[],previa?.visitas):[];
    const zona=plan?.tipo==='zonaGPS'?ZonaMovil.crear(v,plan,F,datos,revision):null;
    let ruta=plan?.ruta,indice=0,actual,ultimo,pendientes=[],indicadores=[];
    function mostrar(p){
      if(p.tipo==='zonaGPS'){
        indicadores.forEach(m=>m.remove());indicadores=[];ruta=null;
        v.aviso('');v.lineas('prevista',[],'azul');
        const anteriores=datos.filter(r=>['sesion','avanceGPS'].includes(r.tipo)&&r.alumno_id===S.iniciar?.alumno_id).map(r=>r.datos);
        ZonaMovil.mostrar(v,p,p.idZona,anteriores);return;
      }
      ZonaMovil.limpiar(v);
      ruta=p.ruta;indice=0;v.aviso('');v.lineas('prevista',[ruta.linea],'azul');
      v.info(p.nombre+' · '+ruta.min+' min · '+ruta.km.toFixed(1)+' km');
      v.encuadrar(ruta.linea);indicadores.forEach(m=>m.remove());
      indicadores=p.paradas.map((punto,i)=>{
        const circular=MotorRuta.dist(ruta.linea[0],ruta.linea.at(-1))<10;
        if(circular&&i===p.paradas.length-1)return null;
        const ubicacion=i===0?ruta.linea[0]:i===p.paradas.length-1?ruta.linea.at(-1):punto.coords[0];
        return v.marca(ubicacion,i===0&&circular?'↻':String(i+1),punto.nombre,'var(--rt-text)');
      }).filter(Boolean);
    }
    if(plan&&!zona)mostrar(plan);
    if(!F){
      const inicio=S.vista==='iniciar'?S.iniciar:null;
      v.estado(SINCRONIZAR_RUTAS&&datos.some(r=>r.pendiente)?'Envío pendiente':'En este dispositivo');
      v.panel.innerHTML='<h3>Recorridos y zonas GPS</h3><p id="rt-sync-gps">Las zonas de tu autoescuela aparecen aquí automáticamente.</p><div id="rt-lista"></div><label class="btn btn-sec rt-elegir">Importar recorrido o copia<input class="rt-fichero" id="rt-importar" type="file"></label><p>Los archivos .aularuta y .aulazona también se pueden abrir como copias locales.</p>';
      const lista=v.q('#rt-lista');
      const progreso=document.createElement('button');
      progreso.className='btn btn-pri rt-item';progreso.id='rt-mapa-progreso';
      progreso.textContent='Mapa de progreso';
      progreso.onclick=()=>{
        if(!visible()||cuentaActual()!==db.cuenta)return;
        v.d.close();
        const visor=VistaRuta.ventana('Mapa de progreso',db);
        if(!visor)return;
        visor.panel.innerHTML='<div class="rt-row rt-modos"><button id="rt-avance" class="btn btn-sec">Progreso</button><button id="rt-zonas" class="btn btn-sec">Editar mapa</button></div><section id="rt-editor-zonas" hidden></section>';
        const profesor=S.perfil.id;
        const vigente=()=>visible()&&cuentaActual()===db.cuenta&&S.perfil?.id===profesor&&visor.d.open;
        const misAlumnos=()=>(S.alumnos||[]).filter(a=>a.profesor_id===profesor);
        const editor=EditorZonas.crear(visor,db,misAlumnos(),{
          movil:true,nombres:S.zonas||[],vigente,
          leerZonas:async()=> (await visibles(db)).filter(z=>z.tipo==='zonaGPS'),
          leerSesiones:async aid=>(await visibles(db,aid)).filter(r=>r.alumno_id===aid&&['sesion','avanceGPS'].includes(r.tipo))
        });
        visor.map.on('click',e=>editor.click(e.lngLat.toArray()));
        for(const modo of ['zonas','avance'])visor.q('#rt-'+modo).onclick=()=>editor.cambiar(modo);
        visor.d.addEventListener('rt-alumnos',()=>{
          if(vigente())editor.actualizarAlumnos(misAlumnos());
        });
        if(inicio?.alumno_id&&misAlumnos().some(a=>a.id===inicio.alumno_id))visor.q('#zg-alumno').value=inicio.alumno_id;
        editor.cambiar('avance');
        visor.d.addEventListener('close',()=>{if(inicio&&inicio===S.iniciar&&visible())preparar(inicio,false)});
      };
      const elegir=document.createElement('button');
      elegir.className='btn btn-pri';elegir.hidden=true;
      elegir.textContent='Usar en esta práctica';
      lista.after(elegir);
      const botones=new Map();
      function agregar(r){
        if(botones.has(r.id))return;
        const b=document.createElement('button');b.className='fila';
        const texto=document.createElement('div'),titulo=document.createElement('div'),sub=document.createElement('div');
        titulo.className='fila-tit';sub.className='fila-sub';
        titulo.textContent=r.datos.nombre;
        sub.textContent=r.tipo==='zonaGPS'?'Zona GPS · '+r.datos.vias.length+' tramos · '+(r.clave?'Autoescuela':'Copia local'):[r.datos.fecha,r.datos.hora,alumno(r.alumno_id)?.nombre,r.datos.permiso,r.datos.ruta.min+' min',r.datos.ruta.km.toFixed(1)+' km'].filter(Boolean).join(' · ');
        texto.append(titulo,sub);b.append(texto);
        b.onclick=()=>{
          for(const otro of botones.values())otro.setAttribute('aria-pressed',String(otro===b));
          mostrar(r.datos);
          v.elegirZonaMapa?.(r.datos);
          const sel=document.getElementById('rt-asignada');
          elegir.hidden=!inicio||!sel||!Array.from(sel.options).some(o=>o.value===r.id);
          elegir.onclick=()=>{
            if(inicio!==S.iniciar||!sel?.isConnected)return;
            sel.value=r.id;sel.dispatchEvent(new Event('change'));v.d.close();
          };
        };botones.set(r.id,b);lista.prepend(b);
      }
      const archivo=v.q('#rt-importar');
      archivo.onchange=async()=>{
        if(!archivo.files.length)return;
        archivo.disabled=true;
        try{
          const r=await importar(archivo.files[0],db);
          if(cuentaActual()!==db.cuenta||!visible())return;
          if(S.iniciar&&document.getElementById('rt-asignada'))await preparar(S.iniciar);
          if(!v.d.open)return;
          agregar(r);botones.get(r.id).onclick();v.estado(r.tipo==='zonaGPS'?'Zona importada':'Ruta importada');
        }catch{v.aviso('No se pudo importar el recorrido o la zona. Comprueba el archivo y el espacio disponible.')}
        finally{archivo.disabled=false;archivo.value=''}
      };
      for(const r of datos.filter(r=>r.tipo==='zonaGPS'&&!r.archivada||r.tipo==='asignacion'&&(!r.datos.profesor_id||r.datos.profesor_id===S.perfil?.id)&&(!r.datos.fecha||r.datos.fecha>=fechaLocal()))){
        agregar(r);
      }
      v.d.addEventListener('zonas-gps',async()=>{
        const zonas=(await visibles(db,inicio?.alumno_id)).filter(r=>r.tipo==='zonaGPS');
        if(!v.d.open||!visible()||cuentaActual()!==db.cuenta)return;
        for(const z of zonas){
          const b=botones.get(z.id);
          if(b?.getAttribute('aria-pressed')==='true')elegir.hidden=true;
          b?.remove();botones.delete(z.id);
          if(!z.archivada)agregar(z);
        }
      });
      sincronizar();
      VistaRuta.descargas(v,db);v.panel.prepend(progreso);v.panel.querySelector('details').open=true;
      if(inicio?.plan)botones.get(inicio.plan)?.onclick();
      const sesiones=datos.filter(r=>r.tipo==='sesion'&&(!inicio?.alumno_id||inicio.alumno_id===r.alumno_id)&&r.datos.profesor_id===S.perfil?.id&&alumno(r.alumno_id))
        .sort((a,b)=>b.datos.inicio-a.datos.inicio);
      if(sesiones.length){
        const historial=document.createElement('details');
        historial.innerHTML='<summary>Prácticas en este dispositivo</summary>';
        for(const r of sesiones){
          const b=document.createElement('button');b.className='btn btn-sec rt-item';
          b.textContent=[r.datos.fecha,alumno(r.alumno_id).nombre,r.datos.desglose?Trayectos.descripcion(r.datos.trayecto,Trayectos.resumen(r.datos.desglose)):r.datos.zonaGPS||(r.datos.visitas||[]).length+' puntos'].join(' · ');
          b.onclick=()=>abrir({gpsCuenta:db.cuenta,gpsId:r.id,plan:r.datos.plan,alumno_id:r.alumno_id},true);
          historial.append(b);
        }
        v.panel.append(historial);
      }
      return;
    }
    if(revision){
      const sesion=previa;
      if(!sesion){v.aviso('Sin registro GPS disponible');return}
      const grupos=sesion.tramos;
      v.estado(grupos.length?'Revisión':'Sin trazado GPS');
      const disponibles=new Set(puntos.map(p=>p.id));
      for(const punto of plan?.paradas||[])if(punto.id&&!disponibles.has(punto.id)){
        puntos.push(punto);disponibles.add(punto.id);
      }
      if(!zona){v.lineas('real',grupos,'verde');v.encuadrar(grupos.flat())}
      v.panel.innerHTML=(puntos.length?'<h3>Puntos practicados</h3><p>Comprueba las visitas. Una marca sin valorar conserva el resultado anterior.</p>':'')+'<div id="rt-revisar"></div><button class="rt-item btn btn-pri" id="rt-ok">Guardar revisión</button>';
      const tramos=document.createElement('details');
      tramos.innerHTML='<summary>Corregir trazado · '+grupos.length+(grupos.length===1?' tramo':' tramos')+'</summary><p>Desmarca los tramos incorrectos y revisa sus puntos antes de guardar.</p>';
      v.panel.insertBefore(tramos,v.q('#rt-revisar'));
      const omitir=new Set(),valoresPrevios=new Map();
      const elegidos=()=>grupos.filter((_,i)=>!omitir.has(i));
      const cobertura=()=>sesion.cobertura?.filter((_,i)=>!omitir.has(i))||[];
      const filtrar=partes=>partes.filter((_,i)=>!omitir.has(i));
      const zonasLocales=()=>sesion.zonasLocales?.map(z=>({...z,cobertura:filtrar(z.cobertura),pasadas:z.pasadas&&filtrar(z.pasadas)}))
        .filter(z=>z.cobertura.some(c=>Object.keys(c).length))||[];
      const balance=sesion.desglose?Trayectos.revision(v,sesion.trayecto,()=>filtrar(sesion.desglose),
        datos.filter(r=>r.tipo==='sesion'&&r.alumno_id===F.alumno_id&&r.id!==F.gpsId).map(r=>r.datos)):null;
      const cartografia=datos.filter(z=>z.tipo==='zonaGPS'&&corresponde(z,F.alumno_id));
      const historial=datos.filter(r=>['sesion','avanceGPS'].includes(r.tipo)&&r.alumno_id===F.alumno_id&&r.id!==F.gpsId);
      const nueva=F===S.flujo&&(sesion.cobertura||sesion.zonasLocales?.length);
      const anteriores=nueva?ProgresoGPS.recuperar(cartografia,historial):[];
      const previo=nueva?ProgresoGPS.resumen(cartografia,anteriores):null;
      function actualizarResumen(){
        balance?.();
        const otras=zonasLocales();
        if(previo?.total){
          const fila={id:F.gpsId,datos:{...sesion,cobertura:cobertura(),zonasLocales:otras,pasadas:sesion.pasadas&&filtrar(sesion.pasadas)}};
          const fin=ProgresoGPS.resumen(cartografia,[...anteriores,fila]);
          const texto=document.createElement('p');texto.id='zg-nuevos';texto.className='rt-text';
          texto.textContent='Mapa de progreso · '+previo.porcentaje+' % → '+fin.porcentaje+' % · '+ZonasGPS.distancia(fin.metros-previo.metros)+' nuevos';
          v.q('#zg-nuevos')?.remove();tramos.before(texto);
        }
        const detectadas=otras.filter(z=>Object.values(SyncZonas.unir(z.cobertura)).some(ZonasGPS.completa));
        if(detectadas.length){
          const nota=document.createElement('p');
          nota.id='zg-otras';
          nota.textContent='Zonas recorridas · '+detectadas.map(z=>z.nombre).join(' · ');
          v.q('#zg-otras')?.remove();
          tramos.before(nota);
        }else{
          v.q('#zg-otras')?.remove();
        }
      }
      if(zona)zona.revisar(cobertura());
      const cortes=grupos.length>1?CortesGPS.revisar(v,sesion,plan,omitir,tramos):null;
      if((sesion.trayecto||cortes)&&zona){
        v.lineas('real',grupos,'verde',3);v.encuadrar(grupos.flat());
        const conjunto=document.createElement('button');conjunto.className='btn btn-sec rt-item';
        conjunto.textContent='Ver trayecto completo';conjunto.onclick=()=>v.encuadrar(elegidos().flat());
        v.q('.zg-avance').after(conjunto);
      }
      actualizarResumen();cortes?.actualizar();
      grupos.forEach((g,i)=>{
        const etiqueta=document.createElement('label');
        const interruptor=document.createElement('input');interruptor.type='checkbox';interruptor.checked=true;interruptor.style.width='auto';
        const km=g.slice(1).reduce((s,p,j)=>s+MotorRuta.dist(g[j],p),0)/1000;
        etiqueta.append(interruptor,' Tramo '+(i+1)+' · '+km.toFixed(2)+' km');
        tramos.append(etiqueta);
        interruptor.onchange=()=>{
          if(interruptor.checked)omitir.delete(i);else omitir.add(i);
          if(zona)zona.revisar(cobertura());
          if(!zona||sesion.trayecto||cortes)v.lineas('real',elegidos(),'verde');
          actualizarResumen();cortes?.actualizar();
          v.encuadrar(g);
          const controles=v.q('#rt-revisar').querySelectorAll('select');
          for(const [j,p] of puntos.entries()){
            const s=controles[j];
            if(!s||!MotorRuta.paso(g,p))continue;
            if(!elegidos().some(t=>MotorRuta.paso(t,p))&&s.value){
              valoresPrevios.set(p.id,s.value);s.value='';s.onchange();
            }else if(interruptor.checked&&valoresPrevios.has(p.id)&&!s.value){
              s.value=valoresPrevios.get(p.id);valoresPrevios.delete(p.id);s.onchange();
            }
          }
        };
      });
      for(const p of puntos.sort((a,b)=>Number(sesion.visitas.includes(b.id))-Number(sesion.visitas.includes(a.id)))){
        const row=document.createElement('div');row.className='rt-row';
        const label=document.createElement('label');label.textContent=p.nombre;
        const s=document.createElement('select');
        for(const [k,t] of [['','Sin visitar'],['visita','Visitado'],['bien','Bien'],['repetir','Repetir']])s.add(new Option(t,k));
        s.className='campo';
        s.value=sesion.marcas[p.id]||(sesion.visitas.includes(p.id)?'visita':'');
        s.onchange=()=>{
          sesion.visitas=sesion.visitas.filter(x=>x!==p.id);
          if(s.value)sesion.visitas.push(p.id);
          delete sesion.marcas[p.id];if(['bien','repetir'].includes(s.value))sesion.marcas[p.id]=s.value;
        };
        s.id='rt-eval-'+v.q('#rt-revisar').childElementCount;label.htmlFor=s.id;
        s.setAttribute('aria-label',p.nombre);row.append(label,s);v.q('#rt-revisar').append(row);
        if(!zona)v.marca(p.coords[0],'•',p.nombre,'var(--rt-azul)',()=>s.focus());
      }
      v.boton('#rt-ok',async()=>{
        if(!visible()||cuentaActual()!==db.cuenta)throw Error('El perfil ha cambiado');
        const ultima=await db.leer('registros',F.gpsId);
        if(ultima?.retirada||ultima?.deleted)throw Error('Esta ruta ya no está disponible');
        if(!ultima||ultima.alumno_id!==F.alumno_id||JSON.stringify(ultima.datos.tramos)!==JSON.stringify(grupos))
          throw Error('El recorrido ha cambiado. Vuelve a abrirlo para revisarlo.');
        await db.guardar('sesion',{...ultima.datos,tramos:elegidos(),...(sesion.cobertura?{cobertura:cobertura()}:{}),visitas:sesion.visitas,marcas:sesion.marcas,
          ...(cortes?{extremosGPS:filtrar(cortes.datos)}:{}),
          zonasLocales:zonasLocales(),pasadas:sesion.pasadas&&filtrar(sesion.pasadas),
          ...(sesion.desglose?{desglose:filtrar(sesion.desglose)}:{}),
          ...(omitir.size?{calles:[],faltanCalles:true}:{})},F.alumno_id,F.gpsId);
        v.d.close();sincronizar();
      });
      return;
    }
    v.d.classList.add('rt-conduccion');
    v.panel.innerHTML='<button class="btn btn-sec btn-peq" id="rt-pantalla">Mantener encendida</button><h3 id="rt-sig">Buscando posición…</h3><p id="rt-faltan"></p><div class="rt-row"><button class="btn btn-sec" id="rt-centro">Centrar</button><button class="btn btn-pri" id="rt-recalcular">Recalcular</button></div>';
    const reintentar=document.createElement('button');
    reintentar.className='btn btn-sec rt-item rt-reintentar';reintentar.textContent='Reintentar GPS';reintentar.hidden=true;
    reintentar.onclick=async()=>{
      if(F!==S.flujo||F.cerrada||F.sinGps||F.pausada_ms||!visible())return;
      reintentar.disabled=true;
      try{await parar(F);await reanudar(F)}finally{reintentar.disabled=false}
    };
    v.panel.append(reintentar);
    if(contenedor){
      controlesMapa(v);
      if(!plan&&!F.trayecto)v.d.classList.add('rt-libre');
    }
    const areas=await db.leer('meta','areas')||[];
    const clasificar=F.trayecto?await Trayectos.motor(db,F.trayecto):null;
    const nombres=F.trayecto?Trayectos.etiquetas(F.trayecto):null;
    if(!v.d.open)return;
    const estimar=CortesGPS.vista(v,plan?.ruta?.linea);
    const libre=!plan&&ZonaMovil.libre(v,datos.filter(z=>z.tipo==='zonaGPS'&&!z.archivada&&corresponde(z,F.alumno_id)),
      datos.filter(r=>['sesion','avanceGPS'].includes(r.tipo)&&r.alumno_id===F.alumno_id).map(r=>r.datos),F);
    let siguiendo=true,anterior=0,pausaMostrada=null;
    if(zona)zona.conducir(()=>{siguiendo=false;v.q('#rt-centro').textContent='Centrar'});
    v.map.on('dragstart',()=>{siguiendo=false;v.q('#rt-centro').textContent=zona?'Centrar':'Volver a mi posición'});
    const actualizar=async()=>{
      if(!v.d.open||F!==S.flujo||F.cerrada||F.cancelada||!visible()){v.d.close();return}
      const pausa=F.pausada_ms;
      if(F.sinGps||pausa){
        v.d.classList.remove('rt-activo');
        reintentar.hidden=true;
        v.estado(F.sinGps?'GPS desactivado':'En pausa');
        v.q('#rt-sig').textContent=plan?.nombre||'Práctica libre';
        // Al volver desde Hoy se reconstruye el último trazado sin reactivar el GPS.
        if(F.sinGps||pausaMostrada===pausa)return;
      }
      const lecturas=await leer(F),pos=lecturas.at(-1);
      if(!v.d.open||F!==S.flujo||F.pausada_ms!==pausa||F.cancelada||F.cerrada)return;
      pausaMostrada=pausa;
      if(pausa&&!pos)return;
      if(zona)zona.actualizar(lecturas);
      const problema=Conduccion.aviso();
      const antiguo=!pos||Date.now()-pos[2]>30000;
      reintentar.hidden=!!pausa||(!problema&&!antiguo);
      if(!pausa&&(problema||antiguo)){
        v.d.classList.remove('rt-activo');
        v.estado(problema||'Sin señal GPS reciente');
        v.q('#rt-sig').textContent=problema==='Ubicación no permitida'?'Permite la ubicación en el navegador':'Buscando posición…';
        if(actual){if(!zona)v.info('Última posición conocida');actual=null}
        return;
      }
      if(!pausa){
        v.estado(MapaRuta.cubierto(pos,areas)||plan?.entorno?'GPS activo':'Fuera del mapa descargado');
        v.d.classList.add('rt-activo');
      }
      if(actual?.[2]===pos[2])return;
      if(v.q('.rt-aviso').textContent==='Esperando una posición GPS.')v.aviso('');
      const tramos=MotorRuta.tramos(lecturas,F.cortes);
      if(tramos.length>1)estimar(tramos,CortesGPS.extremos(tramos,F));
      if(siguiendo){
        if(!actual)v.map.jumpTo({center:pos.slice(0,2),zoom:contenedor?15:16});
        else{
          const pixel=v.map.project(pos.slice(0,2)),lienzo=v.map.getContainer();
          const margen=Math.min(lienzo.clientWidth,lienzo.clientHeight)*.24;
          if(pixel.x<margen||pixel.x>lienzo.clientWidth-margen||pixel.y<margen||pixel.y>lienzo.clientHeight-margen)v.map.panTo(pos.slice(0,2),{duration:350});
        }
      }
      const tramo=clasificar&&pos[3]<=25?nombres[clasificar(pos,actual)]:'';
      actual=pos;if(ultimo)ultimo.setLngLat(pos.slice(0,2));else ultimo=v.marca(pos,'●','Posición',zona?'var(--rt-azul)':'var(--rt-verde)');
      if(zona){v.q('#rt-sig').textContent=pos[3]>20?'Señal imprecisa':tramo||plan.nombre;return}
      v.lineas('real',tramos.map(t=>t.map(p=>p.slice(0,2))),'verde');
      pendientes=(plan?.paradas.slice(1,-1)||[]).filter(p=>!tramos.some(t=>MotorRuta.paso(t,p)));
      v.q('#rt-faltan').textContent=pendientes.map(p=>p.nombre).join(' → ');
      if(ruta){
        // Reconstruir el avance al reabrir el mapa a mitad de una práctica.
        if(ruta.linea.length<=5000){
          for(let j=anterior;j<lecturas.length-1;j+=Math.max(1,Math.ceil(lecturas.length/240))){
            indice=MotorRuta.guia(ruta,lecturas[j],indice).i;
          }
        }
        anterior=lecturas.length;
        const g=MotorRuta.guia(ruta,pos,indice);indice=g.i;
        const salida=MotorRuta.dist(pos,ruta.linea[0]);
        if(g.desvio&&indice===0&&salida<=300){
          v.info('Inicio del recorrido a '+Math.round(salida)+' m');
          v.q('#rt-sig').textContent='Acércate a la salida';
          return;
        }
        const distancia=g.metros>=1000?(g.metros/1000).toFixed(1)+' km':g.metros>=25?Math.round(g.metros/10)*10+' m':'';
        v.info([distancia,g.texto].filter(Boolean).join(' · '));
        v.q('#rt-sig').textContent=pendientes[0]?.nombre||'Destino';
      }else{
        const avance=libre&&libre(lecturas);
        v.info(avance||'');v.q('#rt-sig').textContent=tramo||'Práctica libre';
      }
    };
    v.boton('#rt-pantalla',Conduccion.alternar);Conduccion.estado();
    v.boton('#rt-centro',()=>{siguiendo=true;v.q('#rt-centro').textContent='Centrar';if(actual&&zona)v.map.jumpTo({center:actual.slice(0,2),zoom:16});else if(actual)v.map.panTo(actual.slice(0,2));else if(ruta)v.encuadrar(ruta.linea);else v.aviso('Esperando una posición GPS.')});
    if(!plan||zona||SERVICIO_RUTAS.startsWith('http:'))v.q('#rt-recalcular').style.display='none';
    v.boton('#rt-recalcular',async()=>{
      if(!actual||!plan||!hayRed())throw Error('Se necesita posición, ruta y conexión');
      ruta=await MapaRuta.calcular([{coords:[actual]},...pendientes,plan.paradas.at(-1)]);
      indice=0;anterior=(await leer(F)).length;v.lineas('prevista',[ruta.linea],'azul');v.encuadrar(ruta.linea);
    });
    let leyendo=false;
    const tick=async()=>{
      if(leyendo||document.hidden)return;
      leyendo=true;
      try{await actualizar()}catch{v.aviso('Comprueba la señal GPS')}finally{leyendo=false}
    };
    tick();const timer=setInterval(tick,1000);v.d.addEventListener('close',()=>clearInterval(timer));
  }
  window.addEventListener('online',()=>setTimeout(sincronizar,0));
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)sincronizar()});
  setInterval(()=>{if(document.visibilityState==='visible'&&cuentaActual())sincronizar()},60000);
  function controles(I){
    if(!visible()||I.tipo==='pista')return '';
    return '<div class="card card-pad rt-iniciar"><div class="rt-eleccion" hidden><label>Trayecto habitual<select id="rt-trayecto" class="campo"><option value="">Sin desglose por trayecto</option></select></label><small id="rt-acumulado"></small></div><label>Recorrido o zona GPS<select id="rt-asignada" class="campo"><option value="">Práctica libre</option></select></label><div id="rt-resumen" aria-live="polite"></div><button class="lnk" onclick="RutaMovil.abrir()">Ver rutas y mapas</button>'+(gps()?'<label class="rt-gps"><input type="checkbox" onchange="S.iniciar.sinGps=!this.checked" '+(I.sinGps?'':'checked')+'> Registrar GPS durante la clase</label><small>La pantalla se mantendrá encendida si el dispositivo lo permite. En la web deja AulaMovil visible.</small>':'<small>GPS no disponible. Abre la web con HTTPS y permite la ubicación.</small>')+'</div>';
  }
  return {comprobarPerfil,visible,permitido,alternar,controles,iniciar,parar,reanudar,preparar,abrir,integrar,finalizar,asociar,sincronizar};
})();

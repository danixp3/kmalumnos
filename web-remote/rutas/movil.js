const PilotoMovil=(()=>{
  // Preferencia local por cuenta, perfil y navegador. No se guarda en la ficha.
  const clave=()=>cuentaActual()&&S.perfil?.id?'aula_piloto:'+cuentaActual()+':'+S.perfil.id:null;
  // Solo controla la interfaz del piloto. La cuenta compartida permite cambiar de perfil.
  let autorizado=null;
  const identidad=()=>clave()&&JSON.stringify([clave(),S.perfil.nombre]);
  const permitido=()=>!!autorizado&&autorizado===identidad();
  async function comprobarPerfil(){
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
  let ocupado=false,activo=null;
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
  async function sincronizar(){
    if(!visible())return;
    if(ocupado||!cuentaActual())return;
    ocupado=true;
    try{
      const db=base();
      if(S.alumnos?.length)await db.aplicarPlazos(S.alumnos,fechaLocal());
      if(!SINCRONIZAR_RUTAS||!hayRed())return;
      const lista=await db.sincronizar();
      if(lista&&db.cuenta===cuentaActual())await db.completarCalles();
    }catch{}finally{ocupado=false}
  }
  const visibles=async db=>[...(await db.todos()).filter(r=>!r.deleted&&!r.retirada),...(await db.leer('meta','portatiles')||[])];
  const corresponde=(r,id)=>r.portatil?(!r.datos.permiso||r.datos.permiso===alumno(id)?.permiso):r.alumno_id===id;
  async function importar(f,db){
    if(f.size>4000000)throw Error();
    const {version,nombre,permiso,ruta,paradas}=JSON.parse(await f.text());
    const texto=x=>typeof x==='string'&&x.length<=512;
    const coord=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&Math.abs(p[0])<=180&&Math.abs(p[1])<=85;
    if(version!==1||!texto(nombre)||!nombre.trim()||!texto(permiso)||!Array.isArray(paradas)||paradas.length<2||paradas.length>64||
      !paradas.every(p=>texto(p.nombre)&&Array.isArray(p.coords)&&p.coords.length&&p.coords.length<=64&&p.coords.every(coord)&&
        (!p.id||typeof p.id==='string'&&/^[a-f0-9-]{36}$/i.test(p.id)))||
      !Array.isArray(ruta.linea)||ruta.linea.length<2||ruta.linea.length>80000||!ruta.linea.every(coord)||
      !Number.isFinite(ruta.km)||ruta.km<0||!Number.isFinite(ruta.min)||ruta.min<0||
      !Array.isArray(ruta.giros)||!ruta.giros.every(g=>Number.isInteger(g.i)&&g.i>=0&&g.i<ruta.linea.length&&texto(g.texto)))throw Error();
    const lista=await db.leer('meta','portatiles')||[];
    const r={tipo:'asignacion',portatil:true,id:crypto.randomUUID(),updated_at:new Date().toISOString(),datos:{nombre,permiso,ruta,paradas}};
    await db.poner('meta','portatiles',[...lista,r]);
    return r;
  }
  async function preparar(I){
    if(!visible())return;
    const sel=document.getElementById('rt-asignada');if(!sel||!cuentaActual())return;
    const db=base(),areas=await db.leer('meta','areas')||[];
    const lista=(await visibles(db)).filter(r=>r.tipo==='asignacion'&&corresponde(r,I.alumno_id)&&
      (!r.datos.fecha||r.datos.fecha===fechaLocal())&&(!r.datos.profesor_id||r.datos.profesor_id===S.perfil?.id))
      .sort((a,b)=>Number(!!b.datos.fecha)-Number(!!a.datos.fecha)||b.updated_at.localeCompare(a.updated_at));
    if(!sel.isConnected)return;
    sel.options.length=1;
    for(const r of lista){
      const p=r.datos;
      sel.add(new Option([p.hora,p.nombre,p.ruta.min+' min',p.ruta.linea.every(c=>MapaRuta.cubierto(c,areas))?'Mapa listo':'Falta mapa'].filter(Boolean).join(' · '),r.id));
    }
    sel.value=I.plan??lista.find(r=>!r.portatil)?.id??'';I.plan=sel.value;
    sel.onchange=()=>I.plan=sel.value;
  }
  function iniciar(F,I){
    if(!visible())return;
    if(!F||I.tipo==='pista'||(!gps()&&!I.plan))return;
    F.plan=I.plan||'';F.gpsId=crypto.randomUUID();F.gpsCuenta=cuentaActual();F.sinGps=!!I.sinGps;
    F.cortes=[];guardarFlujo();reanudar(F);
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
    Conduccion.mantener(false);
    if(activo===F.gpsId||!activo){activo=null;await gps().detener()}
    if(borrar)await gps().leer({id:F.gpsId,borrar:true});
  }
  async function leer(F){
    if(F.gpsCuenta!==cuentaActual()||!gps())return [];
    return (await gps().leer({id:F.gpsId})).puntos;
  }
  const puntosDe=(datos,F)=>datos.filter(r=>r.tipo==='punto'&&(!r.datos.permiso||r.datos.permiso===alumno(F.alumno_id)?.permiso)).map(r=>({...r.datos,id:r.id}));
  async function finalizar(F){
    if(!visible())return;
    if(!F.gpsId||F.gpsCuenta!==cuentaActual())return;
    try{
      await parar(F);
      const db=base(),datos=await visibles(db);
      const tramos=MotorRuta.tramos(await leer(F),F.cortes);
      const puntos=puntosDe(datos,F);
      const asignada=datos.find(r=>r.id===F.plan&&corresponde(r,F.alumno_id));
      for(const p of asignada?.datos.paradas||[])if(p.id&&!puntos.some(x=>x.id===p.id))puntos.push(p);
      const visitas=puntos.filter(p=>tramos.some(t=>MotorRuta.paso(t,p))).map(p=>p.id);
      const sesion={inicio:F.inicio_ms,fecha:F.fecha,profesor_id:F.profesor_id,practicas:F.practica_ids||[],cid:F.cid||null,
        plan:F.plan,tramos:tramos.map(t=>MotorRuta.simplificar(t)),visitas,marcas:{},calles:[],faltanCalles:true};
      if(!sesion.tramos.length&&!F.plan&&!puntos.length){await parar(F,true);return}
      await db.guardar('sesion',sesion,F.alumno_id,F.gpsId);
      await parar(F,true);sincronizar();
      if(F===S.flujo)await abrir(F,true);
    }catch(e){toast('No se pudo completar el recorrido. Revisa el almacenamiento y la ubicación.',5000)}
  }
  async function asociar(op,json){
    if(!visible())return;
    if(!json?.practica_ids?.length||op.uid!==cuentaActual())return;
    const db=base();
    const r=(await visibles(db)).find(r=>r.tipo==='sesion'&&(op.cuerpo.cid?r.datos.cid===op.cuerpo.cid:r.datos.practicas.includes(op.cuerpo.practica_id)));
    if(r){r.datos.practicas=json.practica_ids;await db.guardar('sesion',r.datos,r.alumno_id,r.id);sincronizar()}
  }
  async function abrir(F=null,revision=false){
    if(!visible())return;
    const db=base(),datos=await visibles(db);
    if(F&&F.gpsCuenta!==db.cuenta)return;
    if(db.cuenta!==cuentaActual()||!visible())return;
    const v=VistaRuta.ventana(revision?'Revisar recorrido':F?'En ruta':'Rutas y mapas',db);
    const plan=datos.find(r=>r.tipo==='asignacion'&&r.id===F?.plan&&corresponde(r,F.alumno_id))?.datos;
    const puntos=F?puntosDe(datos,F):[];
    let ruta=plan?.ruta,indice=0,actual,ultimo,pendientes=[],indicadores=[];
    function mostrar(p){
      ruta=p.ruta;indice=0;v.lineas('prevista',[ruta.linea],'azul');v.encuadrar(ruta.linea);
      v.info(p.nombre+' · '+ruta.min+' min · '+ruta.km.toFixed(1)+' km');
      indicadores.forEach(m=>m.remove());
      indicadores=p.paradas.map(punto=>v.marca(punto.coords[0],'•',punto.nombre,'var(--rt-text)'));
    }
    if(plan)mostrar(plan);
    if(!F){
      v.estado(SINCRONIZAR_RUTAS&&datos.some(r=>r.pendiente)?'Envío pendiente':'En este dispositivo');
      v.panel.innerHTML='<h3>Recorridos</h3><label>Importar recorrido del ordenador (.aularuta)<input id="rt-importar" type="file"></label>';
      const archivo=v.q('#rt-importar');
      archivo.onchange=async()=>{
        if(!archivo.files.length)return;
        archivo.disabled=true;
        try{
          const r=await importar(archivo.files[0],db);
          if(cuentaActual()!==db.cuenta)return;
          if(S.iniciar&&document.getElementById('rt-asignada'))await preparar(S.iniciar);
          mostrar(r.datos);v.estado('Ruta importada');v.aviso('Elige el recorrido al iniciar la clase.');
        }catch{v.aviso('No se pudo importar el recorrido. Comprueba el archivo y el espacio disponible.')}
        finally{archivo.disabled=false;archivo.value=''}
      };
      for(const r of datos.filter(r=>r.tipo==='asignacion'&&(!r.datos.profesor_id||r.datos.profesor_id===S.perfil?.id)&&(!r.datos.fecha||r.datos.fecha>=fechaLocal()))){
        const b=document.createElement('button');b.className='btn btn-sec rt-item';b.textContent=[r.datos.fecha,r.datos.hora,alumno(r.alumno_id)?.nombre,r.datos.nombre].filter(Boolean).join(' · ');
        b.onclick=()=>mostrar(r.datos);v.panel.append(b);
      }
      VistaRuta.descargas(v,db);v.panel.querySelector('details').open=true;
      return;
    }
    if(revision){
      const sesion=datos.find(r=>r.id===F.gpsId)?.datos;
      if(!sesion){v.aviso('Sin registro GPS disponible');return}
      const grupos=sesion.tramos;
      const disponibles=new Set(puntos.map(p=>p.id));
      for(const punto of plan?.paradas||[])if(punto.id&&!disponibles.has(punto.id)){
        puntos.push(punto);disponibles.add(punto.id);
      }
      v.lineas('real',grupos,'verde');v.encuadrar(grupos.flat());
      v.panel.innerHTML='<h3>Puntos practicados</h3><p>Comprueba las visitas. Una marca sin valorar conserva el resultado anterior.</p><div id="rt-revisar"></div><button class="rt-item btn btn-pri" id="rt-ok">Guardar revisión</button>';
      const tramos=document.createElement('details');
      tramos.innerHTML='<summary>Corregir trazado · '+grupos.length+(grupos.length===1?' tramo':' tramos')+'</summary><p>Desmarca los tramos incorrectos y revisa sus puntos antes de guardar.</p>';
      v.panel.insertBefore(tramos,v.q('#rt-revisar'));
      const omitir=new Set();
      const elegidos=()=>grupos.filter((_,i)=>!omitir.has(i));
      grupos.forEach((g,i)=>{
        const etiqueta=document.createElement('label');
        const interruptor=document.createElement('input');interruptor.type='checkbox';interruptor.checked=true;interruptor.style.width='auto';
        const km=g.slice(1).reduce((s,p,j)=>s+MotorRuta.dist(g[j],p),0)/1000;
        etiqueta.append(interruptor,' Tramo '+(i+1)+' · '+km.toFixed(2)+' km');
        tramos.append(etiqueta);
        interruptor.onchange=()=>{
          if(interruptor.checked)omitir.delete(i);else omitir.add(i);
          v.lineas('real',elegidos(),'verde');
          v.encuadrar(g);
          for(const [j,p] of puntos.entries()){
            const s=v.q('#rt-revisar').querySelectorAll('select')[j];
            if(s&&grupos.some(t=>MotorRuta.paso(t,p))&&!elegidos().some(t=>MotorRuta.paso(t,p))){
              s.value='';s.onchange();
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
        s.setAttribute('aria-label',p.nombre);row.append(label,s);v.q('#rt-revisar').append(row);
        v.marca(p.coords[0],'•',p.nombre,'var(--rt-azul)',()=>s.focus());
      }
      v.boton('#rt-ok',async()=>{
        const ultima=await db.leer('registros',F.gpsId);
        if(ultima?.retirada||ultima?.deleted)throw Error('Esta ruta ya no está disponible');
        await db.guardar('sesion',{...ultima.datos,tramos:elegidos(),visitas:sesion.visitas,marcas:sesion.marcas,
          ...(omitir.size?{calles:[],faltanCalles:true}:{})},F.alumno_id,F.gpsId);
        v.d.close();sincronizar();
      });
      return;
    }
    v.d.classList.add('rt-conduccion');
    v.panel.innerHTML='<button class="btn btn-sec btn-peq" id="rt-pantalla">Mantener encendida</button><h3 id="rt-sig">Buscando posición…</h3><p id="rt-faltan"></p><div class="rt-row"><button class="btn btn-sec" id="rt-centro">Centrar</button><button class="btn btn-pri" id="rt-recalcular">Recalcular</button></div>';
    const areas=await db.leer('meta','areas')||[];
    const actualizar=async()=>{
      if(!v.d.open||F!==S.flujo||F.cerrada){v.d.close();return}
      const tramos=MotorRuta.tramos(await leer(F),F.cortes);
      const pos=tramos.at(-1)?.at(-1);
      if(!pos||Date.now()-pos[2]>30000){v.estado('Sin señal GPS reciente');return}
      v.estado(MapaRuta.cubierto(pos,areas)?'GPS activo':'Fuera del mapa descargado');
      if(!actual)v.map.jumpTo({center:pos.slice(0,2),zoom:16});
      if(actual&&!v.map.getBounds().contains(pos.slice(0,2)))v.map.panTo(pos.slice(0,2));
      actual=pos;ultimo?.remove();ultimo=v.marca(pos,'●','Posición','var(--rt-verde)');
      v.lineas('real',tramos.map(t=>t.map(p=>p.slice(0,2))),'verde');
      pendientes=(plan?.paradas.slice(1,-1)||[]).filter(p=>!tramos.some(t=>MotorRuta.paso(t,p)));
      v.q('#rt-faltan').textContent=pendientes.map(p=>p.nombre).join(' → ');
      if(ruta){
        const g=MotorRuta.guia(ruta,pos,indice);indice=g.i;v.info(g.texto);
        v.q('#rt-sig').textContent=pendientes[0]?.nombre||'Destino';
      }else v.q('#rt-sig').textContent='Práctica libre';
    };
    v.boton('#rt-pantalla',Conduccion.alternar);Conduccion.estado();
    v.boton('#rt-centro',()=>{if(actual)v.map.panTo(actual.slice(0,2))});
    if(SERVICIO_RUTAS.startsWith('http:'))v.q('#rt-recalcular').style.display='none';
    v.boton('#rt-recalcular',async()=>{
      if(!actual||!plan||!hayRed())throw Error('Se necesita posición, ruta y conexión');
      ruta=await MapaRuta.calcular([{coords:[actual]},...pendientes,plan.paradas.at(-1)]);
      indice=0;v.lineas('prevista',[ruta.linea],'azul');v.encuadrar(ruta.linea);
    });
    const tick=()=>actualizar().catch(()=>v.aviso('Comprueba la señal GPS'));
    tick();const timer=setInterval(tick,3000);v.d.addEventListener('close',()=>clearInterval(timer));
  }
  window.addEventListener('online',sincronizar);
  setInterval(()=>{if(document.visibilityState==='visible'&&cuentaActual())sincronizar()},60000);
  function controles(I){
    if(!visible()||I.tipo==='pista')return '';
    return '<div class="card card-pad"><label>Recorrido<select id="rt-asignada" class="campo"><option value="">Práctica libre</option></select></label><button class="lnk" onclick="RutaMovil.abrir()">Ver rutas y descargar mapas</button>'+(gps()?'<label style="display:block"><input type="checkbox" onchange="S.iniciar.sinGps=!this.checked" '+(I.sinGps?'':'checked')+'> Registrar GPS durante la clase</label><small>La pantalla se mantendrá encendida si el dispositivo lo permite. En la web deja AulaMovil visible.</small>':'<small>GPS no disponible. Abre la web con HTTPS y permite la ubicación.</small>')+'</div>';
  }
  return {comprobarPerfil,visible,permitido,alternar,controles,iniciar,parar,reanudar,preparar,abrir,finalizar,asociar,sincronizar};
})();

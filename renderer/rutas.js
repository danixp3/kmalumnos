// Planificación, cobertura y asignación desde el escritorio.
async function abrirRutas(alumnoId,reservaId){
  const [uid,alumnos,reservas,zonas]=await Promise.all([window.api.cuentaRutas(),window.api.getAlumnos(getSucursalActual()),window.api.getReservas(getSucursalActual()),window.api.getZonasPractica()]);
  const reserva=reservas.find(r=>r.id===reservaId);
  const db=DatosRuta.para(uid,(cursor,filas)=>window.api.syncRutas(uid,cursor,filas));
  const v=VistaRuta.ventana('Rutas de prácticas',db);
  if(!v)return;
  const {panel,q,boton}=v;
  const opciones=lista=>lista.map(z=>`<option>${esc(z)}</option>`).join('');
  panel.innerHTML=`<div class="rt-row rt-modos"><button class="btn btn-outline rt-on" aria-pressed="true" id="rt-itinerario">Itinerario</button><button class="btn btn-outline" aria-pressed="false" id="rt-zonas">Zonas GPS</button><button class="btn btn-outline" aria-pressed="false" id="rt-avance">Mapa de progreso</button></div>
    <section id="rt-editor"><label>Alumno<select id="rt-alumno" ${reserva?'disabled':''}><option value="">Sin alumno · preparar plantilla</option>${alumnos.filter(a=>!a.anonimizado_en&&!a.deleted).map(a=>`<option value="${Number(a.id)}">${esc([a.nombre,a.apellidos,a.permiso].filter(Boolean).join(' · '))}</option>`).join('')}</select></label>
    <div id="rt-prof"></div>
    <div class="rt-row"><label>Duración (min)<input type="number" id="rt-min" min="5" max="480" value="${Number(reserva?.duracion_min)||45}"></label>
    <label>Margen (min)<input type="number" id="rt-margen" min="0" value="5"></label></div>
    <div class="rt-row"><select id="rt-modo" aria-label="Prioridad"><option value="nuevo">Zonas nuevas</option><option value="refuerzo">Refuerzos</option></select><button class="btn btn-primary" id="rt-sug">Sugerir</button></div>
    <h3>Itinerario</h3><p>Marca la salida y el destino en el mapa. Los siguientes toques añaden paradas. Arrastra para moverlas.</p>
    <button class="btn btn-outline rt-item" id="rt-directa">Xinzo de Limia → Ourense</button>
    <div id="rt-orden"></div>
    <div class="rt-row"><button class="btn btn-outline" id="rt-calc">Calcular</button><button class="btn btn-outline" id="rt-limpiar">Nueva ruta</button></div>
    <div class="rt-row rt-sentidos"><button class="btn btn-outline" id="rt-invertir">Invertir sentido</button>
    <button class="btn btn-outline" id="rt-volver">Volver a la salida</button></div>
    <input id="rt-nombre" aria-label="Nombre de la ruta" placeholder="Nombre de la ruta" maxlength="80">
    <div class="rt-row"><select id="rt-zona" aria-label="Zona"><option value="">Todas las zonas</option>${opciones(zonas)}</select>
    <input id="rt-permiso" aria-label="Permiso" placeholder="Permiso" maxlength="12"></div>
    <div class="rt-row"><button class="btn btn-outline" id="rt-guardar">Guardar plantilla</button><button class="btn btn-primary" id="rt-asignar">Asignar ${reserva?'a la reserva':'al alumno'}</button></div>
    <button class="btn btn-outline rt-item" id="rt-portatil">Exportar recorrido para la tablet</button>
    <details open><summary>Plantillas y asignaciones</summary><div id="rt-plantillas"></div></details>
    <details open><summary>Puntos y maniobras</summary><p>Con el marcador seleccionado guarda un punto. Para una maniobra, marca en orden la entrada, el giro y la salida en una ruta nueva.</p>
    <input id="rt-nuevo" placeholder="Ej. Rotonda · tercera salida" maxlength="80">
    <div class="rt-row"><button class="btn btn-outline" id="rt-punto">Guardar punto</button><button class="btn btn-outline" id="rt-maniobra">Guardar maniobra</button></div>
    <label><input id="rt-historica" type="checkbox" style="width:auto;min-height:auto"> Representa toda la zona seleccionada</label>
    <div id="rt-puntos"></div></details>
    <details open><summary>Historial y cobertura</summary><div id="rt-hist"></div></details></section><section id="rt-editor-zonas" hidden></section>`;
  const editor=EditorZonas.crear(v,db,alumnos,{nombres:zonas});
  VistaRuta.descargas(v,db);
  const valor=id=>q('#rt-'+id).value.trim();
  const actual=()=>alumnos.find(a=>a.id===Number(valor('alumno')));
  const id=()=>actual()?.id;
  let paradas=[],ruta=null,seleccion=0,marcas=[],puntos=[],sesiones=[],anteriores=[],version=0,datos=[];
  const estado=p=>MotorRuta.estado(p,sesiones,anteriores);
  function item(dest,texto,fn){
    const b=document.createElement('button');b.className='btn btn-outline rt-item';b.textContent=texto;b.onclick=fn;q('#rt-'+dest).append(b);return b;
  }
  function botones(){
    const lista=paradas.length>=2;
    q('#rt-calc').disabled=!lista;
    q('#rt-sug').disabled=!lista||!id();
    q('#rt-directa').hidden=!!paradas.length;
    q('.rt-sentidos').hidden=!lista||MotorRuta.dist(paradas[0].coords[0],paradas.at(-1).coords.at(-1))<10;
    q('#rt-invertir').hidden=paradas.some(p=>p.coords.length!==1);
    q('#rt-asignar').disabled=!ruta?.km||!id();
    q('#rt-guardar').disabled=q('#rt-portatil').disabled=!ruta?.km;
    q('#rt-limpiar').disabled=!paradas.length&&!valor('nombre');
  }
  v.d.addEventListener('rt-fin',botones);
  function pintar(){
    if(editor.activo())return;
    botones();
    marcas.forEach(m=>m.remove());marcas=[];
    v.lineas('prevista',ruta?[ruta.linea]:[],'azul');
    v.info(ruta?`${ruta.km.toFixed(1)} km · ${ruta.min} min + ${valor('margen')} min de margen${ruta.min+Number(valor('margen'))>Number(valor('min'))?' · Excede la duración':''}`:'Selecciona dos puntos para calcular');
    q('#rt-orden').innerHTML='';
    q('#rt-puntos').innerHTML='';
    for(const p of puntos){
      const e=estado(p),t=`${p.nombre} · ${e.estado} (${e.veces})`;
      const agregar=()=>insertar(structuredClone(p));
      const b=item('puntos',t,agregar);
      b.style.borderLeft='5px solid '+VistaRuta.colores[e.estado];
      marcas.push(v.marca(p.coords[0],String(e.veces),t,VistaRuta.colores[e.estado],agregar));
    }
    paradas.forEach((p,i)=>{
      const row=document.createElement('div');row.className='rt-row';
      const texto=(i===0?'Salida':i===paradas.length-1?'Destino':i+1)+' · '+p.nombre;
      row.innerHTML=`<button class="btn btn-outline ${seleccion===i?'rt-on':''}">${esc(texto)}</button><button class="btn btn-outline btn-icon rt-mini" aria-label="Subir"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20V4m-7 7 7-7 7 7"/></svg></button><button class="btn btn-outline btn-icon rt-mini" aria-label="Quitar"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m6 6 12 12M6 18 18 6"/></svg></button>`;
      const elegir=()=>{seleccion=i;pintar();v.map.panTo(p.coords[0])};
      row.children[0].title=texto;row.children[0].onclick=elegir;row.children[1].disabled=!i;
      row.children[1].onclick=()=>{if(i){paradas.splice(i-1,0,...paradas.splice(i,1));cambio(i-1)}};
      row.children[2].onclick=()=>{paradas.splice(i,1);cambio(0)};
      q('#rt-orden').append(row);
      p.coords.forEach((c,j)=>marcas.push(v.marca(c,String(i+1),texto,seleccion===i?'var(--rt-fuerte)':'var(--rt-text)',elegir,n=>{
        p.coords[j]=n;delete p.id;delete p.zonaHistorica;p.nombre='Punto ajustado';cambio(i);
      })));
    });
  }
  async function calcular(){
    const n=++version;
    v.info('Calculando por carretera…');
    let r;
    try{r=await MapaRuta.calcular(paradas)}catch(e){if(n!==version)return;pintar();throw e}
    if(n===version&&v.d.open){
      ruta=r;
      const desfase=Math.max(MotorRuta.dist(paradas[0].coords[0],r.linea[0]),MotorRuta.dist(paradas.at(-1).coords.at(-1),r.linea.at(-1)));
      v.aviso(!r.km?'Añade una parada para completar el circuito.':desfase>45?'El trazado queda a '+Math.round(desfase)+' m de un extremo. Acerca el marcador a la vía.':'');
      pintar();
    }
  }
  function cambio(i){
    seleccion=i;ruta=null;version++;v.aviso('');pintar();
    if(paradas.length>=2)calcular().catch(e=>v.aviso(e.message));
  }
  function insertar(p){
    if(MotorRuta.expandir(paradas).length+p.coords.length>64){v.aviso('Máximo de 64 puntos por recorrido');return}
    const i=paradas.length<2?paradas.length:paradas.length-1;
    paradas.splice(i,0,p);cambio(i);
  }
  v.map.on('click',e=>editor.activo()?editor.click(e.lngLat.toArray()):insertar({nombre:'Mapa',coords:[e.lngLat.toArray()]}));
  for(const modo of ['zonas','avance'])q('#rt-'+modo).onclick=()=>{
    version++;marcas.forEach(m=>m.remove());marcas=[];
    v.lineas('prevista',[],'azul');v.lineas('historial',[],'verde',4);
    editor.cambiar(modo);
  };
  q('#rt-itinerario').onclick=()=>{
    if(!editor.activo())return;
    editor.cambiar(false);mostrar();
    if(ruta)v.encuadrar(ruta.linea);
    else if(paradas.length>=2)calcular().catch(e=>v.aviso(e.message));
  };
  function mostrar(){
    if(!v.d.open||editor.activo())return;
    const filtra=p=>(!valor('zona')||p.zona===valor('zona'))&&(!valor('permiso')||!p.permiso||p.permiso.toUpperCase()===valor('permiso').toUpperCase());
    puntos=datos.filter(r=>r.tipo==='punto'&&filtra(r.datos)).map(r=>({...r.datos,id:r.id}));
    sesiones=datos.filter(r=>r.tipo==='sesion'&&r.alumno_id===id()).map(r=>r.datos).sort((a,b)=>b.inicio-a.inicio);
    q('#rt-plantillas').innerHTML='';q('#rt-hist').innerHTML='';
    for(const r of datos){
      if(r.tipo==='plantilla'&&filtra(r.datos)||r.tipo==='asignacion'&&r.alumno_id===id()){
        const p=r.datos;
        item('plantillas',(r.tipo==='plantilla'?'':'Asignada · ')+p.nombre+' · '+p.ruta.min+' min',()=>{
          version++;paradas=structuredClone(p.paradas);ruta=p.ruta;seleccion=0;
          q('#rt-nombre').value=p.nombre;q('#rt-zona').value=p.zona;q('#rt-permiso').value=p.permiso;
          if(!reserva&&p.duracion)q('#rt-min').value=p.duracion;
          if(Number.isFinite(p.margen))q('#rt-margen').value=p.margen;
          v.aviso('');v.encuadrar(ruta.linea);mostrar();
        });
      }
    }
    const ver=lista=>{
      const grupos=lista.flatMap(s=>s.tramos||[]);
      v.lineas('historial',grupos,'verde',4);v.encuadrar(grupos.flat());
    };
    v.lineas('historial',sesiones.flatMap(s=>s.tramos||[]),'verde',4);
    item('hist','Todas las prácticas · '+sesiones.length,()=>ver(sesiones));
    for(const s of sesiones)item('hist',s.fecha+' · '+(s.visitas||[]).length+' puntos',()=>{
      ver([s]);v.info([...(s.calles||[]),...puntos.filter(p=>s.visitas.includes(p.id)).map(p=>p.nombre+' · '+(s.marcas[p.id]||'Visitado'))].join(' · ')||'Sin valoraciones');
    });
    pintar();
  }
  async function leer(){datos=(await db.todos()).filter(r=>!r.deleted&&!r.retirada);mostrar()}
  async function sincronizar(){
    if(!SINCRONIZAR_RUTAS){if(!editor.activo())v.estado('Solo local');return}
    try{v.estado(await db.sincronizar()?'Sincronizado':'Solo local')}catch{v.estado('Pendiente de sincronizar')}
    if(v.d.open)await leer();
  }
  async function alumno(){
    const a=actual();
    q('#rt-prof').textContent=[reserva?.fecha,reserva?.hora_inicio,reserva?.profesor_nombre||a?.profesor_nombre].filter(Boolean).join(' · ');
    q('#rt-permiso').value=a?.permiso||'';
    paradas=[];ruta=null;version++;anteriores=[];seleccion=0;q('#rt-nombre').value='';v.aviso('');mostrar();
    const previas=a?(await window.api.getPracticas(a.id)).filter(p=>!p.deleted&&p.tipo!=='pista').flatMap(p=>p.zonas||[]):[];
    if(a===actual())anteriores=previas;
    if(a===actual())mostrar();
  }
  q('#rt-alumno').value=String(alumnoId||'');q('#rt-alumno').onchange=alumno;
  for(const k of ['zona','permiso','min','margen','modo'])q('#rt-'+k).onchange=()=>{
    version++;mostrar();if(!ruta&&paradas.length>=2)calcular().catch(e=>v.aviso(e.message));
  };
  q('#rt-nombre').oninput=()=>{q('#rt-limpiar').disabled=!paradas.length&&!valor('nombre')};
  boton('#rt-limpiar',()=>{paradas=[];q('#rt-nombre').value='';cambio(0)});
  boton('#rt-directa',()=>{
    if(paradas.length)return;
    const {origen,destino,puntos,nombre}=MotorRuta.xinzo;
    paradas=puntos.map((p,i)=>({nombre:i?destino:origen,coords:[p.slice()]}));
    if(!valor('nombre'))q('#rt-nombre').value=nombre;
    cambio(0);v.encuadrar(puntos);
  });
  boton('#rt-invertir',()=>{
    // Recalcular por carretera respeta sentidos únicos. Las maniobras tienen orden propio.
    if(paradas.some(p=>p.coords.length!==1))return;
    paradas.reverse();cambio(0);
  });
  boton('#rt-volver',()=>{
    if(!paradas.length||MotorRuta.expandir(paradas).length>=64)throw Error('Revisa el número de puntos');
    paradas.push({nombre:'Vuelta a la salida',coords:[paradas[0].coords[0].slice()]});
    cambio(paradas.length-1);
  });
  boton('#rt-calc',calcular);
  boton('#rt-sug',async()=>{
    if(!q('#rt-min').checkValidity()||!valor('min')||!q('#rt-margen').checkValidity())throw Error('Revisa la duración y el margen');
    if(!id()||paradas.length<2)throw Error('Selecciona alumno, salida y destino');
    const n=++version;
    v.aviso('');v.info('Comparando trayectos por carretera…');
    const r=await MotorRuta.sugerir({inicio:paradas[0],fin:paradas.at(-1),candidatos:puntos,sesiones,zonas:anteriores,modo:valor('modo'),minutos:Number(valor('min')),margen:Number(valor('margen')),calculo:MapaRuta.calcular,vigente:()=>n===version&&v.d.open}).catch(e=>{if(n===version){pintar();throw e}});
    if(n!==version||!v.d.open)return;
    seleccion=0;paradas=r.paradas.map(p=>structuredClone(p));ruta=r.ruta;v.encuadrar(ruta.linea);pintar();
    v.aviso(paradas.length===2?'Sin objetivos adicionales viables':paradas.slice(1,-1).map(p=>p.nombre+' · '+estado(p).estado).join(' / '));
  });
  const comun=()=>({permiso:valor('permiso').toUpperCase(),zona:valor('zona')});
  async function punto(maniobra){
    const nombre=valor('nuevo');
    if(!nombre||!paradas.length||maniobra&&paradas.length<2)throw Error('Añade nombre y coordenadas');
    if(!maniobra&&q('#rt-historica').checked&&!valor('zona'))throw Error('Selecciona la zona a la que corresponde el punto');
    const elegido=paradas[seleccion],n=version;
    const p={...comun(),nombre,coords:structuredClone(maniobra?MotorRuta.expandir(paradas):[elegido.coords[0]])};
    if(!maniobra&&q('#rt-historica').checked)p.zonaHistorica=p.zona;
    const fila=await db.guardar('punto',p);
    if(n===version&&paradas.includes(elegido)){
      const puntoGuardado={...structuredClone(p),id:fila.id};
      if(maniobra){v.aviso("Maniobra guardada en Puntos y maniobras.")}
      else paradas[paradas.indexOf(elegido)]=puntoGuardado;
    }
    q('#rt-nuevo').value='';q('#rt-historica').checked=false;await leer();sincronizar();
  }
  boton('#rt-punto',()=>punto(false));boton('#rt-maniobra',()=>punto(true));
  async function guardar(asignar){
    if(!ruta?.km||!valor('nombre'))throw Error('Calcula la ruta y ponle nombre');
    if(!q('#rt-min').checkValidity()||!valor('min')||!q('#rt-margen').checkValidity())throw Error('Revisa la duración y el margen');
    if(asignar&&!id())throw Error('Selecciona un alumno');
    if(asignar&&valor('permiso')&&actual().permiso?.toUpperCase()!==valor('permiso').toUpperCase())throw Error('El permiso no corresponde al alumno');
    const datosRuta={...comun(),paradas,ruta,nombre:valor('nombre'),duracion:Number(valor('min')),margen:Number(valor('margen'))};
    if(asignar)Object.assign(datosRuta,{reserva_id:reserva?.id,fecha:reserva?.fecha,hora:reserva?.hora_inicio,profesor_id:reserva?.profesor_id||actual().profesor_id});
    await db.guardar(asignar?'asignacion':'plantilla',datosRuta,asignar?id():null);
    v.aviso(asignar?'Ruta asignada en este equipo':'Plantilla guardada');await leer();sincronizar();
  }
  boton('#rt-guardar',()=>guardar(false));boton('#rt-asignar',()=>guardar(true));
  boton('#rt-portatil',()=>{
    if(!ruta?.km||!valor('nombre'))throw Error('Calcula la ruta y ponle nombre');
    const archivo={version:1,nombre:valor('nombre'),permiso:valor('permiso'),ruta,
      paradas:paradas.map(({nombre,coords,id})=>({nombre,coords,id}))};
    const enlace=document.createElement('a');
    enlace.href=URL.createObjectURL(new Blob([JSON.stringify(archivo)],{type:'application/octet-stream'}));
    enlace.download='Recorrido.aularuta';enlace.click();
    setTimeout(()=>URL.revokeObjectURL(enlace.href),60000);
  });
  await db.aplicarPlazos(alumnos,hoyISO());
  await alumno();await leer();sincronizar();
  const reloj=setInterval(()=>{if(v.d.open)sincronizar()},60000);
  v.d.addEventListener('close',()=>clearInterval(reloj));
}

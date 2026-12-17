const VistaRuta=(()=>{
  function ventana(titulo,db) {
    document.querySelector('dialog.rt')?.close();
    const escritorio=!!window.api?.cuentaRutas;
    const d=document.createElement('dialog');d.className=escritorio?'rt modal':'rt hoja';
    d.setAttribute('aria-labelledby','rt-titulo');
    d.innerHTML=`<div class="rt-cab"> ${escritorio?'<span class="modal-header-icon"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="6" cy="18" r="3"/><circle cx="18" cy="6" r="3"/><path d="M9 18h8a3 3 0 0 0 0-6H7a3 3 0 0 1 0-6h8"/></svg></span>':''}<strong id="rt-titulo">${titulo}</strong><small class="pill"></small><button class="btn ${escritorio?'btn-outline btn-sm':'btn-sec btn-peq'}">Cerrar</button></div>
      <div class="rt-body"><div class="rt-panel"></div><div class="rt-mapa"><div class="rt-lienzo"></div>
      <div class="rt-info"><span></span><span class="rt-aviso"></span></div></div></div>`;
    document.body.append(d);d.tabIndex=-1;d.showModal();d.focus({preventScroll:true});
    const q=s=>d.querySelector(s), panel=q('.rt-panel');
    q('.rt-cab button').onclick=()=>d.close();
    const info=t=>{const el=q('.rt-info span');el.classList.toggle('rt-cifras',/^\d/.test(t));el.textContent=t};
    const aviso=t=>q('.rt-aviso').textContent=t;
    q('.rt-info').setAttribute('role','status');
    const estado=t=>q('.rt-cab small').textContent=t;
    let mapa;
    const faltaMapa='Falta mapa para esta zona.';
    let consulta=0;
    async function comprobarZona(){
      const n=++consulta;
      if(escritorio||!d.open||!mapa)return;
      const areas=await db.leer('meta','areas').catch(()=>[]);
      if(n!==consulta||!d.open)return;
      const centro=mapa.map.getCenter().toArray();
      d.classList.toggle('zg-sin-base',!MapaRuta.cubierto(centro,areas||[]));
      const avisoActual=q('.rt-aviso').textContent;
      if(d.classList.contains('zg-plano')||MapaRuta.cubierto(centro,areas||[])){
        if(avisoActual===faltaMapa)aviso('');
      }else if(!avisoActual)aviso(faltaMapa);
    }
    try{
      mapa=MapaRuta.crear(q('.rt-lienzo'),db,()=>{
        if(escritorio&&!q('.rt-aviso').textContent)aviso('Comprueba el servidor de mapas del ordenador.');
      });
    }catch{
      d.close();d.remove();
      const mensaje='No se pudo abrir el mapa. Comprueba que el dispositivo permite gráficos WebGL.';
      if(typeof toast==='function')toast(mensaje,5000);else window.alert(mensaje);
      return null;
    }
    if(!escritorio&&SERVICIO_RUTAS.startsWith('http:'))mapa.map.on('idle',comprobarZona);
    d.addEventListener('close',()=>{mapa.map.remove();d.remove()});
    const boton=(selector,accion)=>{
      const b=q(selector);
      b.onclick=async()=>{if(b.disabled||b.dataset.ocupado)return;b.disabled=true;b.dataset.ocupado='1';
        try{await accion()}catch(e){aviso(e.message||'No se pudo completar la operación')}finally{delete b.dataset.ocupado;b.disabled=false;d.dispatchEvent(new Event('rt-fin'))}};
    };
    return {d,panel,q,info,aviso,estado,boton,...mapa};
  }
  // Validar cada bloque PNG sin decodificar centenares de imágenes en memoria.
  const tablaCRC=Uint32Array.from({length:256},(_,i)=>{
    for(let n=0;n<8;n++)i=(i>>>1)^((i&1)?0xedb88320:0);
    return i;
  });
  function validarImagen(vista,pos,len){
    const fin=pos+len,bytes=new Uint8Array(vista.buffer);
    if(len<45||vista.getUint32(pos)!==0x89504e47||vista.getUint32(pos+4)!==0x0d0a1a0a||
       vista.getUint32(pos+8)!==13||vista.getUint32(pos+12)!==0x49484452||
       vista.getUint32(pos+16)!==256||vista.getUint32(pos+20)!==256)return false;
    let imagen=false;
    for(let i=pos+8;i+12<=fin;){
      const size=vista.getUint32(i),tipo=vista.getUint32(i+4),finBloque=i+8+size;
      if(finBloque+4>fin)return false;
      let crc=0xffffffff;
      for(let j=i+4;j<finBloque;j++)crc=(crc>>>8)^tablaCRC[(crc^bytes[j])&255];
      if(((~crc)>>>0)!==vista.getUint32(finBloque))return false;
      if(tipo===0x49444154)imagen=true;
      i=finBloque+4;
      if(tipo===0x49454e44)return imagen&&i===fin&&size===0;
    }
    return false;
  }
  function descargas(v,db){
    const c=document.createElement('details');
    c.innerHTML=`<summary>Mapas sin conexión</summary><p>Centra y acerca el mapa al área que quieras guardar.</p>
    <input class="campo" id="rt-area" placeholder="Nombre de la zona"><button class="rt-item btn ${v.d.classList.contains('modal')?'btn-outline':'btn-sec'}" id="rt-descargar">Descargar zona visible</button><p id="rt-areas"></p>`;
    v.panel.append(c);
    async function lista(){
      const areas=await db.leer('meta','areas')||[];
      v.q('#rt-areas').textContent=areas.map(a=>a.nombre).join(' · ')||'Sin zonas descargadas';
    }
    lista();
    // Archivo binario local. Solo cartografía, nunca expedientes ni coordenadas GPS de prácticas.
    if(v.d.classList.contains('modal')){
      const exportar=document.createElement('button');
      exportar.className='rt-item btn btn-outline';exportar.id='rt-exportar';
      exportar.textContent='Exportar última zona para el móvil';c.append(exportar);
      v.boton('#rt-exportar',async()=>{
        const area=(await db.leer('meta','areas'))?.at(-1);
        if(!area)throw Error('Descarga una zona primero');
        const trozos=[],longitudes=[];
        for(const k of MapaRuta.claves(area.b)){
          const data=await db.leer('mapas',k);
          if(!data)throw Error('Descarga incompleta');
          trozos.push(data);longitudes.push(data.byteLength);
        }
        if(trozos.reduce((sum,t)=>sum+t.byteLength,0)>95*1024*1024)throw Error('Elige una zona más pequeña para la tablet');
        const cabecera=new TextEncoder().encode(JSON.stringify({area,longitudes}));
        const enlace=document.createElement('a');
        enlace.href=URL.createObjectURL(new Blob([new Uint32Array([cabecera.length]),cabecera,...trozos]));
        enlace.download=area.nombre+'.aulamapa';enlace.click();
        setTimeout(()=>URL.revokeObjectURL(enlace.href),60000);
      });
    }else{
      const selector=document.createElement('input');selector.type='file';selector.id='rt-archivo';selector.className='rt-fichero';
      const etiqueta=document.createElement('label');etiqueta.className='btn btn-sec rt-elegir';etiqueta.textContent='Importar mapa';
      etiqueta.append(selector);c.prepend(etiqueta);
      if(SERVICIO_RUTAS.startsWith('http:')){
        c.querySelector('p').textContent='Elige un archivo .aulamapa para usarlo sin cobertura.';
        v.q('#rt-area').hidden=true;v.q('#rt-descargar').style.display='none';
      }
      selector.onchange=async()=>{
        const f=selector.files[0];if(!f)return;
        selector.disabled=true;
        const previo=v.q('.rt-cab small').textContent;
        v.estado('Leyendo mapa…');
        try{
          if(f.size>96*1024*1024)throw Error('grande');
          const contenido=await f.arrayBuffer(),vista=new DataView(contenido);
          const n=vista.getUint32(0,true);
          if(n>200000)throw Error();
          const {area,longitudes}=JSON.parse(new TextDecoder().decode(new Uint8Array(contenido,4,n)));
          if(typeof area.nombre!=='string'||area.b.length!==4||!area.b.every(x=>Number.isFinite(x)&&Math.abs(x)<=180)||Math.abs(area.b[1])>85||Math.abs(area.b[3])>85)throw Error();
          const keys=MapaRuta.claves(area.b);
          if(!keys.length||keys.length!==longitudes.length||!longitudes.every(x=>Number.isInteger(x)&&x>8&&x<1000000)||longitudes.reduce((a,b)=>a+b,4+n)!==f.size)throw Error();
          // Validar el archivo entero antes de tocar una zona que ya funciona.
          const pares=[];
          let pos=4+n;
          for(const [i,k] of keys.entries()){
            const len=longitudes[i];
            if(!validarImagen(vista,pos,len))throw Error();
            pares.push([k,contenido.slice(pos,pos+len)]);pos+=len;
          }
          if(!v.d.open)return;
          const areas=(await db.leer('meta','areas')||[]).filter(a=>!a.b.every((x,i)=>x===area.b[i]));
          await db.guardarMapa(pares,[...areas,{nombre:area.nombre.slice(0,100),b:area.b,fecha:Date.now()}]);
          if(!v.d.open)return;
          await lista();v.estado('Mapa importado');v.aviso('');
          if(document.getElementById('rt-asignada')&&S.iniciar)RutaMovil.preparar(S.iniciar).catch(()=>{});
          const fuente=v.map.getSource('calles');
          if(fuente){
            const capa=v.map.getStyle().layers.find(l=>l.id==='mapa');
            const opciones=fuente.serialize();
            v.map.removeLayer('mapa');v.map.removeSource('calles');
            v.map.addSource('calles',opciones);
            v.map.addLayer(capa,v.map.getStyle().layers[1]?.id);v.tema();
          }
          v.map.fitBounds(area.b,{padding:12});
        }catch(e){v.estado(previo);v.aviso(e.message==='grande'?'El mapa supera 96 MB. Exporta una zona más pequeña.':'No se pudo abrir el mapa. Comprueba el archivo y el espacio disponible.')}
        finally{selector.disabled=false;selector.value=''}
      };
    }
    let pendiente='';
    v.boton('#rt-descargar',async()=>{
      const nombre=v.q('#rt-area').value.trim();
      if(!nombre)throw Error('Escribe un nombre para la zona');
      const b=v.map.getBounds().toArray().flat();
      const n=MapaRuta.claves(b).length;
      const peticion=JSON.stringify([b,nombre]);
      if(pendiente!==peticion){
        pendiente=peticion;
        v.q('#rt-descargar').textContent='Confirmar descarga · '+n+' fragmentos';
        return;
      }
      pendiente='';v.q('#rt-descargar').textContent='Descargar zona visible';
      await MapaRuta.descargar(db,b,nombre,(i,n)=>v.estado(`${i} / ${n}`),()=>v.d.open);
      await lista();v.estado('Zona guardada');v.aviso('');
    });
  }
  const colores={Dominado:'var(--rt-verde)',Reforzar:'var(--rt-rojo)',Visitado:'var(--rt-fuerte)',Pendiente:'var(--rt-muted)'};
  return {ventana,descargas,colores};
})();

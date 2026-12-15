const VistaRuta=(()=>{
  function ventana(titulo,db) {
    document.querySelector('dialog.rt')?.close();
    const escritorio=!!window.api?.cuentaRutas;
    const d=document.createElement('dialog');d.className=escritorio?'rt modal':'rt hoja';
    d.setAttribute('aria-labelledby','rt-titulo');
    d.innerHTML=`<div class="rt-cab"> ${escritorio?'<span class="modal-header-icon"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="6" cy="18" r="3"/><circle cx="18" cy="6" r="3"/><path d="M9 18h8a3 3 0 0 0 0-6H7a3 3 0 0 1 0-6h8"/></svg></span>':''}<strong id="rt-titulo">${titulo}</strong><small class="pill"></small><button class="btn ${escritorio?'btn-outline btn-sm':'btn-sec btn-peq'}">Cerrar</button></div>
      <div class="rt-body"><div class="rt-panel"></div><div class="rt-mapa"><div class="rt-lienzo"></div>
      <div class="rt-info"><span></span><span class="rt-aviso"></span></div></div></div>`;
    document.body.append(d);d.showModal();
    const q=s=>d.querySelector(s), panel=q('.rt-panel');
    q('.rt-cab button').onclick=()=>d.close();
    const info=t=>{const el=q('.rt-info span');el.classList.toggle('rt-cifras',/^\d/.test(t));el.textContent=t};
    const aviso=t=>q('.rt-aviso').textContent=t;
    const estado=t=>q('small').textContent=t;
    const mapa=MapaRuta.crear(q('.rt-lienzo'),db,()=>aviso('Mapa sin descargar o servidor de mapas no disponible.'));
    d.addEventListener('close',()=>{mapa.map.remove();d.remove()});
    const boton=(selector,accion)=>{
      const b=q(selector);
      b.onclick=async()=>{if(b.disabled)return;b.disabled=true;
        try{await accion()}catch(e){aviso(e.message||'No se pudo completar la operación')}finally{b.disabled=false}};
    };
    return {d,panel,q,info,aviso,estado,boton,...mapa};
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
        const cabecera=new TextEncoder().encode(JSON.stringify({area,longitudes}));
        const enlace=document.createElement('a');
        enlace.href=URL.createObjectURL(new Blob([new Uint32Array([cabecera.length]),cabecera,...trozos]));
        enlace.download=area.nombre+'.aulamapa';enlace.click();
        setTimeout(()=>URL.revokeObjectURL(enlace.href),60000);
      });
    }else{
      const selector=document.createElement('input');selector.type='file';selector.id='rt-archivo';
      const etiqueta=document.createElement('label');etiqueta.textContent='Importar mapa del ordenador (.aulamapa)';
      etiqueta.append(selector);c.prepend(etiqueta);
      if(SERVICIO_RUTAS.startsWith('http:')){
        c.querySelector('p').textContent='Elige un archivo de mapa guardado en el dispositivo.';
        v.q('#rt-area').hidden=true;v.q('#rt-descargar').style.display='none';
      }
      selector.onchange=async()=>{
        const f=selector.files[0];if(!f)return;
        selector.disabled=true;
        try{
          const n=new DataView(await f.slice(0,4).arrayBuffer()).getUint32(0,true);
          if(n>200000)throw Error();
          const {area,longitudes}=JSON.parse(await f.slice(4,4+n).text());
          if(typeof area.nombre!=='string'||area.b.length!==4||!area.b.every(x=>Number.isFinite(x)&&Math.abs(x)<=180)||Math.abs(area.b[1])>85||Math.abs(area.b[3])>85)throw Error();
          const keys=MapaRuta.claves(area.b);
          if(!keys.length||keys.length!==longitudes.length||!longitudes.every(x=>Number.isInteger(x)&&x>8&&x<1000000)||longitudes.reduce((a,b)=>a+b,4+n)!==f.size)throw Error();
          let pos=4+n;
          for(const [i,k] of keys.entries()){
            const data=await f.slice(pos,pos+longitudes[i]).arrayBuffer();pos+=longitudes[i];
            if(new DataView(data).getUint32(0)!==0x89504e47)throw Error();
            await db.poner('mapas',k,data);
            if(i%20===0)v.estado(i+' / '+keys.length);
          }
          await db.poner('meta','areas',[...(await db.leer('meta','areas')||[]),area]);
          await lista();v.estado('Mapa importado');v.aviso('');
          const fuente=v.map.getSource('calles');
          if(fuente){
            const capa=v.map.getStyle().layers.find(l=>l.id==='mapa');
            const opciones=fuente.serialize();
            v.map.removeLayer('mapa');v.map.removeSource('calles');
            v.map.addSource('calles',opciones);
            v.map.addLayer(capa,v.map.getStyle().layers[1]?.id);
          }
          v.map.fitBounds(area.b,{padding:12});
        }catch{v.aviso('No se pudo abrir el mapa. Comprueba el archivo y el espacio disponible.')}
        finally{selector.disabled=false}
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
      await MapaRuta.descargar(db,b,nombre,(i,n)=>v.estado(`${i} / ${n}`));
      await lista();v.estado('Zona guardada');v.aviso('');
    });
  }
  const colores={Dominado:'var(--rt-verde)',Reforzar:'var(--rt-rojo)',Visitado:'var(--rt-fuerte)',Pendiente:'var(--rt-muted)'};
  return {ventana,descargas,colores};
})();

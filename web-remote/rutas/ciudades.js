// Cartografía solo del móvil. MapLibre lee en local incluso cuando hay red.
const MapasCiudad=(()=>{
  const grande='El mapa es demasiado grande. Prueba con una zona más pequeña.';
  const incompleto='No se completó el mapa. Comprueba la conexión e inténtalo de nuevo.';
  const prefijo='omt/';
  function claves(b){
    if(!b.every(Number.isFinite)||b[0]<-180||b[2]>=180||b[1]<-85||b[3]>85||b[0]>=b[2]||b[1]>=b[3])throw Error(grande);
    const lista=[];
    for(let z=8;z<=14;z++){
      const [x0,y0]=MapaRuta.xyz([b[0],b[3]],z),[x1,y1]=MapaRuta.xyz([b[2],b[1]],z);
      if(lista.length+(x1-x0+1)*(y1-y0+1)>450)throw Error(grande);
      for(let x=x0;x<=x1;x++)for(let y=y0;y<=y1;y++)lista.push(z+'/'+x+'/'+y);
    }
    return lista;
  }
  function limites(puntos,margenKm){
    const b=[180,90,-180,-90];
    for(const [x,y] of puntos){
      b[0]=Math.min(b[0],x);b[1]=Math.min(b[1],y);
      b[2]=Math.max(b[2],x);b[3]=Math.max(b[3],y);
    }
    const dy=margenKm/111,dx=dy/Math.cos((b[1]+b[3])*Math.PI/360);
    return [b[0]-dx,b[1]-dy,b[2]+dx,b[3]+dy];
  }
  function piezas(area){
    if(!area.cajas)return claves(area.b);
    const unicas=new Set();
    for(const caja of area.cajas){
      for(const k of claves(caja))unicas.add(k);
      if(unicas.size>450)throw Error(grande);
    }
    return [...unicas];
  }
  async function descargar(db,area,progreso,signal){
    const lista=piezas(area),pares=[];
    let edicion,total=0;
    // Una sola tanda en vuelo. Reservar margen para la última respuesta (4,2 MB).
    for(let i=0;i<lista.length;i+=4){
      if(total>45000000)throw Error(grande);
      const lote=lista.slice(i,i+4);
      const token=await tokenAcceso();
      if(signal.aborted||uidDeToken(token)!==db.cuenta||cuentaActual()!==db.cuenta||!RutaMovil.visible())throw Error('Sesión cambiada');
      const temporizador=new AbortController();
      const parar=()=>temporizador.abort();
      signal.addEventListener('abort',parar,{once:true});
      const reloj=setTimeout(parar,25000);
      let r,datos;
      try{
        r=await fetch('/api/mapa',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
          body:JSON.stringify({claves:lote,edicion}),signal:temporizador.signal});
        datos=await r.arrayBuffer();
      }catch{throw Error(incompleto)}
      finally{clearTimeout(reloj);signal.removeEventListener('abort',parar)}
      if(r.status===401)throw Error('Vuelve a iniciar sesión para descargar el mapa.');
      if(r.status===413)throw Error(grande);
      const version=r.headers.get('X-Edicion');
      if(!r.ok||!version||edicion&&version!==edicion||datos.byteLength<4*lote.length||datos.byteLength>4200016)throw Error(incompleto);
      edicion=version;
      const vista=new DataView(datos);
      let pos=4*lote.length;
      for(const [j,k] of lote.entries()){
        const n=vista.getUint32(j*4,true);
        if(pos+n>datos.byteLength||n&&vista.getUint8(pos)!==26)throw Error(incompleto);
        pares.push([prefijo+k,datos.slice(pos,pos+n)]);
        pos+=n;total+=n;
      }
      if(pos!==datos.byteLength)throw Error(incompleto);
      progreso(pares.length,lista.length);
    }
    if(!total||!pares.some(([k,a])=>k.startsWith('omt/14/')&&a.byteLength))throw Error('No hay cartografía para esta zona.');
    const espacio=await navigator.storage?.estimate?.().catch(()=>null);
    if(espacio&&espacio.quota-espacio.usage<total+5000000)throw Error('Queda poco espacio para las prácticas. Libera espacio o elige una zona menor.');
    if(signal.aborted||cuentaActual()!==db.cuenta||!RutaMovil.visible())return;
    await db.guardarMapa(pares,{...area,vector:true,fecha:Date.now(),edicion,bytes:total});
    navigator.storage?.persist?.().catch(()=>{});
  }

  // Los rótulos se dibujan con fuentes locales. No hay peticiones de glifos ni de sprites.
  function capas(oscuro){
    const capa=(id,tipo,origen,paint,extra={})=>({id:'ciudad-'+id,type:tipo,source:'ciudad','source-layer':origen,paint,...extra});
    const via=(id,ancho,color,filter,minzoom)=>capa(id,'line','transportation',{
      'line-color':color,'line-width':['interpolate',['linear'],['zoom'],9,id==='autovia'?2.4:id==='avenidas'?1.1:0.65,14,ancho,18,ancho*3]
    },{minzoom,filter,layout:{'line-join':'round','line-cap':'round'}});
    const rotulo=(id,origen,tam,minzoom,linea)=>capa(id,'symbol',origen,{
      'text-color':oscuro?'#f0ede7':'#34383f','text-halo-color':oscuro?'#191e25':'#ffffff','text-halo-width':1.4
    },{minzoom,layout:{'text-field':['coalesce',['get','name'],['get','ref'],''],'text-font':['Barlow'],
      'text-size':tam,'symbol-placement':linea?'line':'point','symbol-spacing':280}});
    const principales=['in','class','motorway','trunk','primary','secondary','tertiary'];
    return [
      capa('parques','fill','landcover',{'fill-color':oscuro?'#223c32':'#d7e8ce'}),
      capa('verde','fill','park',{'fill-color':oscuro?'#214331':'#c6e1ba'}),
      capa('agua','fill','water',{'fill-color':oscuro?'#204966':'#acd9f1'}),
      capa('rios','line','waterway',{'line-color':oscuro?'#407fa8':'#96cdeb','line-width':2}),
      capa('edificios','fill','building',{'fill-color':oscuro?'#323540':'#dfdcd6'},{minzoom:14}),
      via('pasos',1,oscuro?'#434851':'#d8d2c9',['in','class','path','track'],14),
      via('borde',4,oscuro?'#323945':'#c7c5c1',['!in','class','rail','transit','path','track'],10),
      via('vias',3,oscuro?'#5e6775':'#ffffff',['!in','class','rail','transit','path','track'],10),
      via('avenidas',4,oscuro?'#937849':'#f5cb80',principales,8),
      via('autovia',5,oscuro?'#dca047':'#ce9335',['in','class','motorway','trunk'],8),
      rotulo('nombres','transportation_name',13,12,true),
      rotulo('lugares','place',15,8,false)
    ];
  }
  function estilo(protocolo){
    return {type:'vector',tiles:[protocolo+'://omt/{z}/{x}/{y}'],minzoom:8,maxzoom:14};
  }
  let ciudades;
  const normalizar=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
  async function buscar(texto){
    if(!ciudades)ciudades=fetch('rutas/ciudades.tsv').then(async r=>{
      if(!r.ok)throw Error();
      // GeoNames cities5000, CC BY 4.0. Nombre, país y coordenadas redondeadas.
      return (await r.text()).trim().split(/\r?\n/).map(f=>{
        const [nombre,pais,x,y]=f.split('\t');
        return {nombre:nombre+' · '+pais,clave:normalizar(nombre),puntos:[[+x,+y]]};
      });
    }).catch(()=>{ciudades=null;throw Error('Conéctate para cargar el buscador de ciudades.')});
    const q=normalizar(texto),exactas=[],otras=[];
    for(const c of await ciudades){
      if(c.clave===q)exactas.push(c);
      else if(otras.length<8&&c.clave.startsWith(q))otras.push(c);
    }
    return [...exactas,...otras].slice(0,8);
  }

  function panel(v,db,c,selector,actualizar){
    const caja=document.createElement('div');
    caja.className='rt-ciudades';
    caja.innerHTML=`<fieldset>
      <section class="rt-eje">
      <h3>Xinzo de Limia ↔ Ourense</h3>
      <p>Ambas localidades, la A-52 y la N-525. Practica a la ida, en la ciudad y a la vuelta con un solo mapa.</p>
      <button id="rt-xinzo" class="btn btn-pri">Descargar trayecto · 2,8 MB</button>
      </section>
      <div id="rt-guardados"></div>
      <label for="rt-ciudad">Buscar otra localidad</label>
      <div class="rt-row"><input type="search" class="campo" id="rt-ciudad" placeholder="Ej. Ourense" autocomplete="off">
      <button class="btn btn-sec btn-peq" id="rt-ubicar">Mi ubicación</button></div>
      <div id="rt-resultados" data-rapido></div>
      <div id="rt-opciones" hidden><label>Extensión del mapa<select id="rt-lado" class="campo">
      <option value="4">4 × 4 km · Barrio</option><option value="10" selected>10 × 10 km · Ciudad</option>
      <option value="20">20 × 20 km · Alrededores</option></select></label>
      <button id="rt-guardar-ciudad" class="btn btn-pri rt-item"></button>
      <button id="rt-anadir" data-rapido class="btn btn-sec rt-item">Añadir al trayecto</button></div>
      <div id="rt-camino" hidden><h3>Mi trayecto</h3><strong></strong><p></p>
      <button id="rt-combinar" class="btn btn-pri rt-item">Descargar trayecto</button>
      <button id="rt-quitar" class="btn btn-sec rt-item">Quitar última parada</button></div>
      </fieldset>
      <p role="status" id="rt-progreso">Descarga con internet una vez y usa el mapa sin cobertura ni ordenador.</p>
      <button class="btn btn-sec btn-peq" id="rt-cancelar-mapa" hidden>Cancelar descarga</button>
      <small>Ciudades de <a href="https://www.geonames.org/" target="_blank" rel="noopener">GeoNames</a> · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a></small>`;
    c.querySelector('summary').after(caja);
    const q=v.q, entrada=q('#rt-ciudad'),resultados=q('#rt-resultados'),lado=q('#rt-lado'),guardar=q('#rt-guardar-ciudad');
    const progreso=t=>q('#rt-progreso').textContent=t;
    let elegida,consulta=0,control,seleccion,guardadas=[];
    const atajo=document.createElement('button');
    atajo.className='btn btn-sec rt-item';atajo.hidden=true;
    q('#rt-lista').after(atajo);
    const bienvenida=document.createElement('div');
    bienvenida.className='rt-bienvenida';bienvenida.hidden=true;
    bienvenida.innerHTML=`<svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2zM9 3v16m6-14v16"/></svg><strong>Tu mapa sin conexión</strong><span>Busca una ciudad o usa tu ubicación para guardar las calles en este dispositivo.</span>`;
    v.q('.rt-mapa').append(bienvenida);
    function avisoDescarga(texto){
      v.aviso(texto);
      if(!bienvenida.hidden)bienvenida.querySelector('span').textContent=texto;
    }
    function centrar(b){
      v.soltarEncuadre();
      v.map.jumpTo({center:[(b[0]+b[2])/2,(b[1]+b[3])/2],zoom:14});
    }
    function escoger(lugar){
      consulta++;elegida=lugar;resultados.replaceChildren();entrada.value=lugar.plan?'':lugar.nombre;
      q('#rt-opciones').hidden=false;lado.parentElement.hidden=!!lugar.plan;
      q('#rt-anadir').hidden=!!lugar.plan;
      guardar.textContent='Descargar mapa de '+lugar.nombre;
      progreso(lugar.extremos?'Incluye el trazado por carretera, con margen para desvíos y para practicar en ambos extremos.':
        lugar.plan?'Incluye todo el recorrido y 750 m de margen.':'Puedes guardar una localidad o unir varias en un trayecto.');
    }
    entrada.oninput=async()=>{
      const n=++consulta;
      q('#rt-opciones').hidden=true;resultados.replaceChildren();
      if(entrada.value.trim().length<2)return progreso('Escribe al menos dos letras.');
      try{
        const lista=await buscar(entrada.value);
        if(n!==consulta)return;
        progreso(lista.length?'Elige la ciudad que quieres guardar.':'Sin resultados. Puedes usar tu ubicación o elegir una zona GPS.');
        for(const lugar of lista){
          const b=document.createElement('button');b.className='fila';b.textContent=lugar.nombre;
          b.onclick=()=>escoger(lugar);resultados.append(b);
        }
      }catch(e){if(n===consulta)progreso(e.message)}
    };
    v.boton('#rt-ubicar',async()=>{
      const n=++consulta;
      progreso('Buscando tu ubicación…');
      try{
        const {coords}=await new Promise((ok,fallo)=>navigator.geolocation.getCurrentPosition(ok,fallo,{timeout:10000,maximumAge:60000}));
        if(n===consulta)escoger({nombre:'mi ubicación',puntos:[[coords.longitude,coords.latitude]]});
      }catch{if(n===consulta)progreso('No se pudo obtener tu ubicación. Busca la ciudad por nombre.')}
    });
    v.d.addEventListener('close',()=>control?.abort());
    q('#rt-cancelar-mapa').onclick=()=>control?.abort();
    const camino=[],panelCamino=q('#rt-camino');
    function actualizarCamino(){
      panelCamino.hidden=!camino.length;
      panelCamino.querySelector('strong').textContent=camino.map(l=>l.nombre).join(' → ');
      q('#rt-combinar').hidden=camino.length<2;
      panelCamino.querySelector('p').textContent=camino.length<2?
        'Busca ahora el destino o una parada intermedia.':
        'La franja cubre 2,5 km a cada lado de la línea recta entre paradas. Añade localidades intermedias si la carretera se desvía.';
    }
    q('#rt-anadir').onclick=()=>{
      if(!elegida||elegida.plan||q('#rt-opciones').hidden)return;
      if(camino.length>=8)return progreso('Máximo de ocho paradas por trayecto.');
      camino.push({...elegida,nombre:elegida.nombre.replace(/ · [A-Z]{2}$/,'')});
      entrada.value='';elegida=null;q('#rt-opciones').hidden=true;
      actualizarCamino();entrada.focus();progreso('Busca otra localidad o usa tu ubicación.');
    };
    q('#rt-quitar').onclick=()=>{camino.pop();actualizarCamino()};
    v.boton('#rt-combinar',()=>guardarArea({camino:true}));
    v.boton('#rt-xinzo',()=>guardarArea({xinzo:true}));
    v.boton('#rt-guardar-ciudad',()=>guardarArea(elegida));
    async function guardarArea(elegida){
      if(!elegida||selector.disabled||control)return;
      v.aviso('');
      if(!navigator.onLine){
        const texto='Conéctate para descargar. Los mapas guardados siguen disponibles.';
        avisoDescarga(texto);return progreso(texto);
      }
      const previo=q('.rt-cab small').textContent;
      v.estado('Descargando…');
      control=new AbortController();
      const {signal}=control;
      selector.disabled=caja.querySelector('fieldset').disabled=true;q('#rt-cancelar-mapa').hidden=false;
      try{
        const {nombre,puntos,plan,linea,extremos}=elegida;
        let area;
        progreso('Preparando mapa…');
        if(elegida.xinzo){
          const reloj=setTimeout(()=>control.abort(),60000);
          try{
            const r=await fetch('/mapas/xinzo-ourense.bin?v=1',{signal});
            if(!r.ok)throw Error(incompleto);
            const contenido=await r.arrayBuffer();
            const espacio=await navigator.storage?.estimate?.().catch(()=>null);
            if(espacio&&espacio.quota-espacio.usage<contenido.byteLength+5000000)
              throw Error('Queda poco espacio para las prácticas. Libera espacio antes de descargar el mapa.');
            const mapa=await Trayectos.paquete(contenido);
            if(!v.d.open||signal.aborted||db.cuenta!==cuentaActual()||!RutaMovil.visible())return;
            area=mapa.area;
            await db.guardarMapa(mapa.pares,area);
            navigator.storage?.persist?.().catch(()=>{});
          }finally{clearTimeout(reloj)}
        }else{
          if(elegida.camino)area=Trayectos.crear(camino);
          else if(extremos){
            area=Trayectos.crear(extremos,linea);
            area.nombre=area.trayecto.nombre=nombre;
          }else area={b:limites(puntos,plan ? 0.75 : +lado.value/2),nombre:nombre+(plan?'':' · '+lado.value+' km')};
          await descargar(db,area,(i,n)=>{
            const texto='Descargando · '+Math.round(100*i/n)+' %';
            progreso(texto);v.estado(texto);
          },signal);
        }
        if(!v.d.open)return;
        if(signal.aborted)throw Error('Descarga cancelada.');
        v.recargarCiudad();
        if(area.trayecto)v.encuadrar(linea||area.trayecto.puntos);
        else if(plan)v.encuadrar(puntos);else centrar(area.b);
        if(elegida.camino){camino.length=0;actualizarCamino()}
        v.estado('Mapa listo');v.aviso('');
        q('#rt-opciones').hidden=true;entrada.value='';
        progreso(area.nombre+' disponible sin conexión.');
        await actualizar();
      }catch(e){
        v.estado(previo);
        const texto=signal.aborted?'Descarga cancelada.':e.name==='QuotaExceededError'?'No hay espacio suficiente. Prueba con una zona menor.':e instanceof TypeError?incompleto:e.message||incompleto;
        progreso(texto);avisoDescarga(texto);
      }finally{
        control=null;selector.disabled=caja.querySelector('fieldset').disabled=false;q('#rt-cancelar-mapa').hidden=true;
      }
    }
    function mostrarAtajo(){
      bienvenida.hidden=!!seleccion||!!guardadas.length;
      atajo.hidden=!seleccion||seleccion.puntos.every(p=>MapaRuta.cubierto(p,guardadas));
      atajo.textContent='Descargar mapa de '+(seleccion?.nombre||'');
    }
    atajo.onclick=()=>{
      if(control)return;
      escoger(seleccion);c.open=true;
      guardar.scrollIntoView({block:'center'});
    };
    v.elegirZonaMapa=p=>{
      seleccion={nombre:p.nombre,plan:true,puntos:p.ruta?.linea||p.vias.flatMap(via=>via.coords)};
      if(p.ruta){
        const linea=p.ruta.linea;
        const inicio=linea[0],circular=MotorRuta.dist(inicio,linea.at(-1))<1000;
        const fin=circular?linea.reduce((a,b)=>MotorRuta.dist(inicio,a)>MotorRuta.dist(inicio,b)?a:b):linea.at(-1);
        // En los circuitos largos la vuelta puede ir por otra carretera.
        if(MotorRuta.dist(inicio,fin)>=(circular?5000:1000)){
          const rotulo=(parada,defecto)=>parada?.nombre&&parada.nombre!=='Mapa'?parada.nombre:defecto;
          seleccion.linea=linea;
          seleccion.extremos=[{nombre:rotulo(p.paradas[0],'Origen'),puntos:[inicio]},
            {nombre:circular?'Zona de prácticas':rotulo(p.paradas.at(-1),'Destino'),puntos:[fin]}];
        }
      }
      mostrarAtajo();
      if(!control)c.open=false;
    };
    let inicial=true;
    return areas=>{
      guardadas=areas;mostrarAtajo();
      c.querySelector('summary').textContent='Mapas sin conexión'+(areas.length?' · '+areas.length:'');
      const lista=q('#rt-guardados');lista.replaceChildren();
      q('.rt-eje').hidden=areas.some(a=>a.trayecto?.id===Trayectos.xinzo.id);
      function ver(area){
        if(area.trayecto)v.encuadrar(area.trayecto.puntos);
        else centrar(area.b);
        v.aviso('');
      }
      for(const area of areas.slice().reverse()){
        const b=document.createElement('button');b.className='btn btn-sec rt-item';
        b.textContent='Ver '+area.nombre+(area.trayecto?' · Sin conexión':'');
        b.onclick=()=>ver(area);
        lista.append(b);
      }
      if(inicial&&areas.length&&v.d.open&&!v.d.querySelector('#rt-lista [aria-pressed=true]')){
        ver(areas.at(-1));
        c.open=false;
      }
      inicial=false;
    };
  }
  return {panel,estilo,capas,claves,limites,piezas};
})();

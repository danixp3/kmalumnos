const MapaRuta = (() => {
  const base=SERVICIO_RUTAS;
  async function pedir(path,opciones={}){
    if(base.startsWith('http:')&&!window.api?.cuentaRutas)throw Error('El cálculo de rutas está disponible en el ordenador');
    const r=await fetch(base+path,{...opciones,signal:AbortSignal.timeout(15000)});
    if(path==='/route'&&r.status===422)throw Object.assign(Error('No se pudo trazar la ruta. Comprueba las paradas y el servidor.'),{sinRuta:true});
    if(!r.ok)throw Error('Servicio de mapas no disponible ('+r.status+')');
    return r;
  }
  const calcular=paradas=>MotorRuta.calcular(paradas,async datos=>(await pedir('/route',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(datos)})).json());
  const xyz=([lon,lat],z)=>[Math.floor((lon+180)/360*2**z),Math.floor((1-Math.asinh(Math.tan(lat*Math.PI/180))/Math.PI)/2*2**z)];
  function claves(b){
    if(!Array.isArray(b)||b.length!==4||!b.every(Number.isFinite)||b[0]<-180||b[2]>180||b[1]<-85||b[3]>85||b[0]>=b[2]||b[1]>=b[3])throw Error('Zona no válida');
    const lista=[];
    for(let z=8;z<=16;z++){
      const [x0,y0]=xyz([b[0],b[3]],z),[x1,y1]=xyz([b[2],b[1]],z);
      if((x1-x0+1)*(y1-y0+1)>6000)throw Error('Acerca el mapa para descargar una zona más pequeña');
      for(let x=x0;x<=x1;x++)for(let y=y0;y<=y1;y++)lista.push(z+'/'+x+'/'+y);
    }
    return lista;
  }
  async function descargar(db,b,nombre,progreso,seguir=()=>true) {
    const lista=claves(b);
    let indice=0,completos=0,error=null;
    async function trabajador(){
      while(!error&&indice<lista.length&&seguir()){
        const k=lista[indice++];
        try{
          if(!await db.leer('mapas',k)){
            const res=await pedir('/tiles/'+k+'.png');
            if(!res.headers.get('content-type')?.startsWith('image/'))throw Error('Mapa incompleto');
            await db.poner('mapas',k,await res.arrayBuffer());
          }
          progreso(++completos,lista.length);
        }catch(e){error=e}
      }
    }
    await Promise.all([trabajador(),trabajador(),trabajador()]);
    if(error)throw error;
    if(!seguir())return;
    const areas=(await db.leer('meta','areas')||[]).filter(a=>!a.b.every((x,i)=>x===b[i]));
    await db.poner('meta','areas',[...areas,{nombre,b,fecha:Date.now()}]);
  }
  const cubierto=(p,areas)=>areas.some(a=>(a.cajas||[a.b]).some(b=>p[0]>=b[0]&&p[0]<=b[2]&&p[1]>=b[1]&&p[1]<=b[3]));
  function crear(contenedor,db,avisar) {
    const movil=!window.api?.cuentaRutas&&typeof MapasCiudad!=='undefined';
    const protocolo='aula'+Math.random().toString(36).slice(2);
    let transparente;
    async function fondo(){
      const canvas=document.createElement('canvas');canvas.width=canvas.height=256;
      const png=await new Promise(resolve=>canvas.toBlob(resolve));
      return png.arrayBuffer();
    }
    // El IGN recibe solo los índices de la imagen visible. Nunca se guarda en la base de mapas.
    async function foto(k,control){
      const [,z,x,y]=k.split('/');
      const url='https://www.ign.es/wmts/pnoa-ma?SERVICE=WMTS&REQUEST=GetTile&VERSION=1.0.0&LAYER=OI.OrthoimageCoverage&STYLE=default&FORMAT=image/jpeg&TILEMATRIXSET=GoogleMapsCompatible&TILEMATRIX='+z+'&TILEROW='+y+'&TILECOL='+x;
      const limite=setTimeout(()=>{if(!control.signal.aborted){falloFoto();control.abort()}},12000);
      try{
        const r=await fetch(url,{signal:control.signal,credentials:'omit',referrerPolicy:'no-referrer'});
        if(!r.ok||!r.headers.get('content-type')?.startsWith('image/jpeg'))throw Error('Imagen no disponible');
        return {data:await r.arrayBuffer()};
      }catch(e){
        if(!control.signal.aborted)falloFoto();
        throw e;
      }finally{clearTimeout(limite)}
    }
    maplibregl.addProtocol(protocolo,async ({url},control)=>{
      const k=url.split('://')[1].split('?')[0].replace('.png','');
      if(k.startsWith('foto/'))return foto(k,control);
      const copia=await db.leer('mapas',k);
      if(k.startsWith('omt/'))return {data:copia?.byteLength?copia:await db.leer('mapas','eje/'+k.slice(4))||new ArrayBuffer(0)};
      if(copia)return {data:copia};
      if(!movil){
        try{return {data:await (await pedir('/tiles/'+k+'.png')).arrayBuffer()}}
        catch{avisar()}
      }
      // En el móvil el plano de calles se lee exclusivamente del dispositivo.
      transparente??=fondo();
      return {data:(await transparente).slice(0)};
    });
    const estilo=getComputedStyle(contenedor);
    const colorMapa=nombre=>estilo.getPropertyValue(nombre).trim();
    const map=new maplibregl.Map({container:contenedor,center:[-7.863,42.336],zoom:13,minZoom:8,maxZoom:19,
      attributionControl:false,
      style:{version:8,sources:{...(movil?{ciudad:MapasCiudad.estilo(protocolo)}:{}),
        calles:{type:'raster',tileSize:256,maxzoom:16,tiles:[protocolo+'://{z}/{x}/{y}.png']},
        satelite:{type:'raster',tileSize:256,maxzoom:19,bounds:[-18.5,27.5,4.6,44],tiles:[protocolo+'://foto/{z}/{x}/{y}']}},
      layers:[{id:'base',type:'background',paint:{'background-color':colorMapa('--bg')}},...(movil?MapasCiudad.capas(false):[]),
        {id:'mapa',type:'raster',source:'calles',paint:{'raster-fade-duration':0}},
        {id:'satelite',type:'raster',source:'satelite',layout:{visibility:'none'},paint:{'raster-fade-duration':0,'raster-brightness-max':0.84}}]}});
    const creditos=document.createElement('div');creditos.className='rt-creditos';
    creditos.innerHTML='<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a>'+
      (movil?' · <a href="https://openfreemap.org/" target="_blank" rel="noopener">OpenFreeMap</a> · <a href="https://openmaptiles.org/" target="_blank" rel="noopener">© OpenMapTiles</a>':'');
    contenedor.parentElement.append(creditos);
    const marco=contenedor.parentElement,normal=creditos.innerHTML;
    const selector=document.createElement('div');
    selector.className='rt-fondo';selector.dataset.rapido='';
    selector.innerHTML='<span role="status"></span><div role="group" aria-label="Vista del mapa">'+
      '<button type="button" aria-pressed="true" disabled>Mapa</button>'+
      '<button type="button" aria-pressed="false" disabled title="Fotos aéreas del IGN · Requiere internet">Satélite</button></div>';
    marco.append(selector);
    const [plano,satelite]=selector.querySelectorAll('button'),mensaje=selector.firstElementChild;
    let activo=false,temporizador;
    function informar(texto){
      clearTimeout(temporizador);
      mensaje.textContent=texto;
      if(texto)temporizador=setTimeout(()=>mensaje.textContent='',5000);
    }
    function cambiar(fotos){
      if(fotos&&!navigator.onLine){informar('Conéctate a internet para ver las fotos.');return}
      if(activo===fotos)return;
      activo=fotos;
      marco.classList.toggle('rt-satelite',activo);
      plano.setAttribute('aria-pressed',String(!activo));
      satelite.setAttribute('aria-pressed',String(activo));
      creditos.innerHTML=activo?'<a href="https://pnoa.ign.es/pnoa-imagen/visualizadores-y-servicios-web" target="_blank" rel="noopener noreferrer">PNOA MA © IGN</a> · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a>':normal;
      map.setLayoutProperty('satelite','visibility',activo?'visible':'none');
      if(map.getLayer('zona-entorno'))map.setLayoutProperty('zona-entorno','visibility',activo?'none':'visible');
      tema();
      informar(activo?'Cargando fotos…':'');
      marco.dispatchEvent(new Event('rt-fondo'));
    }
    function falloFoto(){
      if(!activo)return;
      cambiar(false);
      informar('No se pudieron cargar las fotos. Volvemos al mapa.');
    }
    map.once('style.load',()=>{plano.disabled=satelite.disabled=false});
    map.on('idle',()=>{if(activo)informar('')});
    plano.onclick=()=>cambiar(false);
    satelite.onclick=()=>cambiar(true);
    window.addEventListener('offline',falloFoto);
    map.once('remove',()=>{
      activo=false;clearTimeout(temporizador);
      window.removeEventListener('offline',falloFoto);
      creditos.remove();selector.remove();
    });
    function recargarCiudad(){
      const fuente=map.getSource('ciudad');
      if(fuente)fuente.setTiles(MapasCiudad.estilo(protocolo).tiles.map(url=>url+'?v='+Date.now()));
    }
    // Cambiar la cartografía sin transformar los colores de trazados ni controles.
    const colores=new Map();
    function tema(){
      if(!map.getLayer('mapa'))return;
      const oscuro=contenedor.matches(':is(body[data-theme="oscuro"],body[data-theme="negro"],:root[data-tema="oscuro"],:root[data-tema="negro"],body.oscuro) *');
      map.setPaintProperty('base','background-color',colorMapa('--bg'));
      if(movil)for(const capa of MapasCiudad.capas(oscuro)){
        for(const [clave,valor] of Object.entries(capa.paint))if(clave.endsWith('color'))map.setPaintProperty(capa.id,clave,valor);
      }
      map.setPaintProperty('mapa','raster-brightness-min',oscuro ? .96 : 0);
      map.setPaintProperty('mapa','raster-brightness-max',oscuro ? .08 : 1);
      map.setPaintProperty('mapa','raster-hue-rotate',oscuro?180:0);
      for(const [id,color] of colores)if(map.getLayer(id))map.setPaintProperty(id,'line-color',colorMapa('--rt-'+color));
    }
    const temas=new MutationObserver(tema);
    for(const nodo of [document.documentElement,document.body])temas.observe(nodo,{attributes:true,attributeFilter:['data-theme','data-tema','class']});
    map.once('style.load',tema);
    map.once('remove',()=>temas.disconnect());
    let encuadre;
    map.on('movestart',e=>{if(e.originalEvent)encuadre=null});
    const observador=new ResizeObserver(()=>{
      map.resize();
      if(encuadre&&!contenedor.closest('.rt-conduccion'))encuadrar(encuadre);
    });
    observador.observe(contenedor);
    map.once('remove',()=>observador.disconnect());
    map.on('error',e=>{
      if(e.sourceId==='satelite')falloFoto();
      else if(e.sourceId==='calles'||e.error?.message==='Failed to fetch')avisar();
      else console.error(e.error||e);
    });
    map.once('remove',()=>maplibregl.removeProtocol(protocolo));
    map.addControl(new maplibregl.NavigationControl({showCompass:false}));
    function superficies(poligonos){
      const id='zg-perimetros';
      const data={type:'FeatureCollection',features:poligonos.map(({ps,color})=>({
        type:'Feature',properties:{color},geometry:{type:'Polygon',coordinates:[[...ps,ps[0]]]}
      }))};
      if(map.getSource(id)){map.getSource(id).setData(data);return}
      if(!map.getLayer('base')){map.once('load',()=>superficies(poligonos));return}
      map.addSource(id,{type:'geojson',data});
      const antes=map.getStyle().layers.find(c=>colores.has(c.id))?.id;
      const color=['get','color'];
      map.addLayer({id:id+'-area',source:id,type:'fill',paint:{'fill-color':color,'fill-opacity':0.14}},antes);
      map.addLayer({id:id+'-borde',source:id,type:'line',paint:{'line-color':'#172334','line-width':5,'line-opacity':0.8}},antes);
      map.addLayer({id,source:id,type:'line',paint:{'line-color':color,'line-width':3}},antes);
    }
    function lineas(id,grupos,color,grosor=5,discontinua=false){
      const data={type:'Feature',properties:{},geometry:{type:'MultiLineString',coordinates:grupos.filter(g=>g.length>1)}};
      if(map.getSource(id))map.getSource(id).setData(data);
      else if(map.isStyleLoaded()||map.getLayer('base')){
        colores.set(id,color);map.addSource(id,{type:'geojson',data});
        const antes=id==='zona-entorno'?['zona-pendiente','zona-recorrida','zona-seleccion'].find(k=>map.getLayer(k)):undefined;
        map.addLayer({id,source:id,type:'line',layout:{'line-join':'round','line-cap':'round'},paint:{'line-width':grosor,'line-color':colorMapa('--rt-'+color),'line-opacity':discontinua ? .78 : .94,...(discontinua?{'line-dasharray':[2,2]}:{})}},antes);
        if(id==='zona-entorno'&&activo)map.setLayoutProperty(id,'visibility','none');
        if(movil&&(id==='real'||id==='estimados'))map.moveLayer('ciudad-lugares');
      }else map.once('load',()=>lineas(id,grupos,color,grosor,discontinua));
    }
    function encuadrar(coords){
      if(!coords.length)return;
      if(movil)encuadre=coords;
      const limites=new maplibregl.LngLatBounds();
      coords.forEach(c=>limites.extend(c.slice(0,2)));
      const margen=Math.max(0,Math.min(48,contenedor.clientHeight/5,contenedor.clientWidth/5));
      const alto=contenedor.clientHeight;
      const arriba=Math.min(alto*.42,Math.max(margen,(contenedor.nextElementSibling?.offsetHeight||0)+34));
      const abajo=Math.min(alto*.28,Math.max(margen,selector.lastElementChild.offsetHeight+16));
      map.fitBounds(limites,{padding:{top:arriba,bottom:abajo,left:margen,right:margen},maxZoom:16,duration:0});
    }
    function marca(c,texto,titulo,color,click,mover){
      const el=document.createElement('button');el.className='rt-pin';el.textContent=texto;el.title=titulo;el.style.backgroundColor=color;
      el.onclick=e=>{e.stopPropagation();click?.()};
      const m=new maplibregl.Marker({element:el,draggable:!!mover}).setLngLat(c.slice(0,2)).addTo(map);
      if(mover)m.on('dragend',()=>mover(m.getLngLat().toArray()));
      return m;
    }
    return {map,lineas,superficies,encuadrar,marca,tema,recargarCiudad,soltarEncuadre:()=>{encuadre=null}};
  }
  async function calles(tramos){
    const nombres=new Set();
    for(const tramo of tramos){
      for(let i=0;i<tramo.length-1;i+=499){
        const shape=tramo.slice(i,i+500).map(([lon,lat])=>({lon,lat}));
        const r=await pedir('/trace_attributes',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({shape})});
        for(const e of (await r.json()).edges||[])for(const n of e.names||[])nombres.add(n);
      }
    }
    return [...nombres];
  }
  return {crear,calcular,descargar,cubierto,claves,calles,xyz};
})();

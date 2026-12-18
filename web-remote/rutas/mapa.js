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
    maplibregl.addProtocol(protocolo,async ({url})=>{
      const k=url.split('://')[1].split('?')[0].replace('.png','');
      const copia=await db.leer('mapas',k);
      if(k.startsWith('omt/'))return {data:copia?.byteLength?copia:await db.leer('mapas','eje/'+k.slice(4))||new ArrayBuffer(0)};
      if(copia)return {data:copia};
      if(!movil){
        try{return {data:await (await pedir('/tiles/'+k+'.png')).arrayBuffer()}}
        catch{avisar()}
      }
      // En el móvil la cartografía se lee exclusivamente del dispositivo.
      transparente??=fondo();
      return {data:(await transparente).slice(0)};
    });
    const estilo=getComputedStyle(contenedor);
    const colorMapa=nombre=>estilo.getPropertyValue(nombre).trim();
    const map=new maplibregl.Map({container:contenedor,center:[-7.863,42.336],zoom:13,minZoom:8,maxZoom:19,
      attributionControl:false,
      style:{version:8,sources:{...(movil?{ciudad:MapasCiudad.estilo(protocolo)}:{}),calles:{type:'raster',tileSize:256,maxzoom:16,tiles:[protocolo+'://{z}/{x}/{y}.png']}},
      layers:[{id:'base',type:'background',paint:{'background-color':colorMapa('--bg')}},...(movil?MapasCiudad.capas(false):[]),{id:'mapa',type:'raster',source:'calles',paint:{'raster-fade-duration':0}}]}});
    const creditos=document.createElement('div');creditos.className='rt-creditos';
    creditos.innerHTML='<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">© OpenStreetMap</a>'+
      (movil?' · <a href="https://openfreemap.org/" target="_blank" rel="noopener">OpenFreeMap</a> · <a href="https://openmaptiles.org/" target="_blank" rel="noopener">© OpenMapTiles</a>':'');
    contenedor.parentElement.append(creditos);
    map.once('remove',()=>creditos.remove());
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
      if(e.sourceId==='calles'||e.error?.message==='Failed to fetch')avisar();
      else console.error(e.error||e);
    });
    map.once('remove',()=>maplibregl.removeProtocol(protocolo));
    map.addControl(new maplibregl.NavigationControl({showCompass:false}));
    function lineas(id,grupos,color,grosor=5,discontinua=false){
      const data={type:'Feature',properties:{},geometry:{type:'MultiLineString',coordinates:grupos.filter(g=>g.length>1)}};
      if(map.getSource(id))map.getSource(id).setData(data);
      else if(map.isStyleLoaded()||map.getLayer('base')){
        colores.set(id,color);map.addSource(id,{type:'geojson',data});
        const antes=id==='zona-entorno'?['zona-pendiente','zona-recorrida','zona-seleccion'].find(k=>map.getLayer(k)):undefined;
        map.addLayer({id,source:id,type:'line',layout:{'line-join':'round','line-cap':'round'},paint:{'line-width':grosor,'line-color':colorMapa('--rt-'+color),'line-opacity':discontinua ? .78 : .94,...(discontinua?{'line-dasharray':[2,2]}:{})}},antes);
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
      map.fitBounds(limites,{padding:{top:arriba,bottom:margen,left:margen,right:margen},maxZoom:16,duration:0});
    }
    function marca(c,texto,titulo,color,click,mover){
      const el=document.createElement('button');el.className='rt-pin';el.textContent=texto;el.title=titulo;el.style.backgroundColor=color;
      el.onclick=e=>{e.stopPropagation();click?.()};
      const m=new maplibregl.Marker({element:el,draggable:!!mover}).setLngLat(c.slice(0,2)).addTo(map);
      if(mover)m.on('dragend',()=>mover(m.getLngLat().toArray()));
      return m;
    }
    return {map,lineas,encuadrar,marca,tema,recargarCiudad,soltarEncuadre:()=>{encuadre=null}};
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

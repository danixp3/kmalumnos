const MapaRuta = (() => {
  const base=SERVICIO_RUTAS;
  async function pedir(path,opciones={}){
    if(base.startsWith('http:')&&!window.api?.cuentaRutas)throw Error('El cálculo de rutas está disponible en el ordenador');
    const r=await fetch(base+path,{...opciones,signal:AbortSignal.timeout(15000)});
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
  async function descargar(db,b,nombre,progreso) {
    const lista=claves(b);
    let i=0;
    for(const k of lista){
      if(!await db.leer('mapas',k)){
        const res=await pedir('/tiles/'+k+'.png');
        if(!res.headers.get('content-type')?.startsWith('image/'))throw Error('Mapa incompleto');
        await db.poner('mapas',k,await res.arrayBuffer());
      }
      progreso(++i,lista.length);
    }
    const areas=await db.leer('meta','areas')||[];
    await db.poner('meta','areas',[...areas,{nombre,b,fecha:Date.now()}]);
  }
  const cubierto=(p,areas)=>areas.some(({b})=>p[0]>=b[0]&&p[0]<=b[2]&&p[1]>=b[1]&&p[1]<=b[3]);
  function crear(contenedor,db,avisar) {
    const protocolo='aula'+Math.random().toString(36).slice(2);
    maplibregl.addProtocol(protocolo,async ({url})=>{
      const k=url.split('://')[1].replace('.png','');
      const copia=await db.leer('mapas',k);
      if(copia)return {data:copia};
      try{return {data:await (await pedir('/tiles/'+k+'.png')).arrayBuffer()}}
      catch{
        avisar();
        // Tile transparente fuera de cobertura para mantener visible la ruta.
        const canvas=document.createElement('canvas');canvas.width=canvas.height=256;
        const png=await new Promise(resolve=>canvas.toBlob(resolve));
        return {data:await png.arrayBuffer()};
      }
    });
    const estilo=getComputedStyle(contenedor);
    const colorMapa=nombre=>estilo.getPropertyValue(nombre).trim();
    const map=new maplibregl.Map({container:contenedor,center:[-7.863,42.336],zoom:13,minZoom:8,maxZoom:19,
      style:{version:8,sources:{calles:{type:'raster',tileSize:256,maxzoom:16,tiles:[protocolo+'://{z}/{x}/{y}.png'],attribution:'© OpenStreetMap contributors'}},
      layers:[{id:'base',type:'background',paint:{'background-color':colorMapa('--bg')}},{id:'mapa',type:'raster',source:'calles',paint:{'raster-fade-duration':0}}]}});
    map.on('error',e=>{
      if(e.sourceId==='calles'||e.error?.message==='Failed to fetch')avisar();
      else console.error(e.error||e);
    });
    map.once('remove',()=>maplibregl.removeProtocol(protocolo));
    map.addControl(new maplibregl.NavigationControl({showCompass:false}));
    function lineas(id,grupos,color,grosor=5){
      const data={type:'Feature',properties:{},geometry:{type:'MultiLineString',coordinates:grupos.filter(g=>g.length>1)}};
      if(map.getSource(id))map.getSource(id).setData(data);
      else if(map.isStyleLoaded()||map.getLayer('base')){
        map.addSource(id,{type:'geojson',data});
        map.addLayer({id,source:id,type:'line',paint:{'line-width':grosor,'line-color':colorMapa('--rt-'+color),'line-opacity':0.8}});
      }else map.once('load',()=>lineas(id,grupos,color,grosor));
    }
    function encuadrar(coords){
      if(!coords.length)return;
      const limites=new maplibregl.LngLatBounds();
      coords.forEach(c=>limites.extend(c.slice(0,2)));
      map.fitBounds(limites,{padding:48,maxZoom:16,duration:0});
    }
    function marca(c,texto,titulo,color,click,mover){
      const el=document.createElement('button');el.className='rt-pin';el.textContent=texto;el.title=titulo;el.style.backgroundColor=color;
      el.onclick=e=>{e.stopPropagation();click?.()};
      const m=new maplibregl.Marker({element:el,draggable:!!mover}).setLngLat(c.slice(0,2)).addTo(map);
      if(mover)m.on('dragend',()=>mover(m.getLngLat().toArray()));
      return m;
    }
    return {map,lineas,encuadrar,marca};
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
  return {crear,calcular,descargar,cubierto,claves,calles};
})();

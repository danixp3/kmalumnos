// Puente local para Valhalla y TileServer GL. No registra coordenadas ni recibe fichas.
const http=require('node:http');
function crear({motor='http://127.0.0.1:8002',mapa='http://127.0.0.1:8080'}={}){
  let estilo;
  return http.createServer(async(req,res)=>{
    const origin=req.headers.origin;
    if(origin&&!['null','https://localhost','capacitor://localhost','http://localhost','https://aulamovil.vercel.app'].includes(origin)){
      res.writeHead(403);res.end();return;
    }
    res.setHeader('Access-Control-Allow-Origin',origin||'null');
    res.setHeader('Access-Control-Allow-Headers','Content-Type');
    res.setHeader('Access-Control-Allow-Methods','GET,POST,OPTIONS');
    res.setHeader('Vary','Origin');
    if(req.method==='OPTIONS'){res.writeHead(204);res.end();return}
    const tile=/^\/tiles\/(\d{1,2})\/(\d{1,6})\/(\d{1,6})\.png$/.exec(req.url);
    const signal=AbortSignal.timeout(14000);
    try {
      let r;
      if(tile&&req.method==='GET'){
        if(!estilo){
          const estilos=await (await fetch(mapa+'/styles.json',{signal})).json();
          estilo=encodeURIComponent(estilos[0].id);
        }
        r=await fetch(mapa+'/styles/'+estilo+'/256/'+tile.slice(1).join('/')+'.png',{signal});
      }else if(req.method==='POST'&&['/route','/trace_attributes'].includes(req.url)){
        let raw='';
        for await(const b of req){raw+=b;if(raw.length>200000){res.writeHead(413);res.end();return}}
        const datos=JSON.parse(raw);
        const ruta=req.url==='/route';
        const puntos=ruta?datos.locations:datos.shape;
        if(!Array.isArray(puntos)||puntos.length<2||puntos.length>(ruta?64:1500)||
          !puntos.every(p=>Number.isFinite(p.lon)&&Number.isFinite(p.lat)&&Math.abs(p.lon)<=180&&Math.abs(p.lat)<=90)){
          res.writeHead(400);res.end();return;
        }
        const coords=puntos.map(({lon,lat})=>({lon,lat}));
        const body=ruta?{locations:coords,language:'es-ES',units:'kilometers',shape_format:'polyline6'}:
          {shape:coords,shape_match:'map_snap',filters:{action:'include',attributes:['edge.names']}};
        body.costing='auto';
        r=await fetch(motor+req.url,{signal,method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
      }else{res.writeHead(404);res.end();return}
      const contenido=Buffer.from(await r.arrayBuffer());
      res.writeHead(r.status,{'Content-Type':tile?'image/png':'application/json','Cache-Control':tile?'private,max-age=86400':'no-store'});
      res.end(contenido);
    }catch{res.writeHead(502);res.end()}
  });
}
if(require.main===module)crear({motor:process.env.MOTOR,mapa:process.env.MAPA}).listen(7070,process.env.HOST||'127.0.0.1');
module.exports=crear;

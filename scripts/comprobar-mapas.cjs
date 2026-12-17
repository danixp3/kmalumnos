// Servicio privado de Ourense, solo llamadas locales con puntos ficticios.
const assert=require('node:assert/strict');
const m=require('../web-remote/rutas/motor');
const base='http://127.0.0.1:7070';
const salida={coords:[[-7.866148,42.338694]]},vuelta={coords:[[-7.858979,42.332113]]};
const peticion=async (path,datos)=>{
  const r=await fetch(base+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(datos),signal:AbortSignal.timeout(15000)});
  assert.equal(r.status,200);
  return r.json();
};
const calculo=ps=>m.calcular(ps,d=>peticion('/route',d));
(async()=>{
 const t=performance.now();
 const directa=await calculo([salida,vuelta]);
 assert.ok(directa.km>1&&directa.km<8);
 assert.ok(directa.giros.length>=2);
 const candidatos=directa.linea.filter((_,i)=>i%5===1).map((c,i)=>({id:String(i),coords:[c]}));
 const sesiones=[{inicio:1,visitas:['1','2'],marcas:{'1':'repetir','2':'bien'}}];
 for(const minutos of [45,60]){
  const r=await m.sugerir({inicio:salida,fin:salida,candidatos,sesiones,zonas:[],modo:'refuerzo',minutos,margen:5,calculo});
  assert.ok(r.paradas.includes(candidatos[1])&&!r.paradas.includes(candidatos[2]));
  assert.ok(r.ruta.min<=minutos-5&&r.ruta.km>0);
  let i=0;
  for(const p of r.ruta.linea){
    const g=m.guia(r.ruta,p,i);
    assert.ok(!g.desvio&&g.i>=i);
    i=g.i;
  }
 }
 const calles=await peticion('/trace_attributes',{shape:directa.linea.map(([lon,lat])=>({lon,lat}))});
 assert.ok(calles.edges[0].names.length>0);
 const png=await fetch(base+'/tiles/13/3917/3030.png',{signal:AbortSignal.timeout(15000)});
 assert.equal(png.status,200);
 assert.equal(Buffer.from(await png.arrayBuffer()).readUInt32BE(),0x89504e47);
 console.log('MAPAS OK',Math.round(performance.now()-t),'ms',directa.linea.length,'puntos',directa.giros.length,'indicaciones');
})().catch(e=>{console.error(e.message);process.exitCode=1});

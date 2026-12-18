const M=require('../web-remote/rutas/motor');
const C=require('../web-remote/rutas/cortes');
const R=require('../web-remote/rutas/red-cortes');
const p=(x,t=0,y=0,precision=5)=>[x/111320,y/111320,t*1000,precision];
const g1=[p(-20,0),p(0,2)],g2=[p(30,8),p(50,10)];
const generar=(grupos,f={},red,itinerario)=>C.calcular(grupos,C.extremos(grupos,f),red,itinerario);
function grafo(puntos,vias,giros=[]){
  return R.crear({b:[-1,-1,1,1],puntos:puntos.map(([x,y])=>[x*1e6/111320,y*1e6/111320]),vias,giros});
}
test('minimizar no es pausar y los puntos GPS originales no se modifican',()=>{
  const originales=JSON.stringify([g1,g2]);
  const grupos=M.tramos([...g1,...g2],[3000]);
  const [unión]=generar(grupos,{cortes:[3000],ocultaciones:[3000]});
  expect(unión).toMatchObject({i:1,segundos:6});
  expect(unión.m).toBeCloseTo(30);
  expect(JSON.stringify(grupos)).toBe(originales);
  expect(generar(grupos,{cortes:[3000]})).toEqual([]);
  expect(generar(grupos,{cortes:[3000,3500],ocultaciones:[3000]})).toEqual([]);
});
test('se respeta el orden, incluso al volver por la misma calle y al eliminar un tramo',()=>{
  const grupos=[g1,g2,[p(2,200),p(22,202)]];
  const datos=C.extremos(grupos,{});
  expect(C.calcular(grupos,datos).map(e=>e.i)).toEqual([1]);
  // Aunque el tercer tramo esté a pocos metros y se haya quitado el segundo.
  const siguientes=[p(12,13),p(32,15)];
  expect(C.calcular([g1,siguientes],[datos[0],{...datos[2],inicio:13000,fin:15000}])).toEqual([]);
  expect(C.calcular([g1,siguientes],[{orden:0,antiguo:true},{orden:2,antiguo:true}])).toEqual([]);
});
test('no conecta dos pasadas distantes en el tiempo, lecturas imprecisas ni saltos imposibles',()=>{
  for(const grupo of [[p(20,300),p(40,303)],[p(15,100),p(35,103)],[p(35,2.1),p(60,4)],
    [p(20,4,0,38),p(30,6)],[p(15,2),p(20,6)],[p(15,1),p(35,2)],[p(30,8),p(10,10)]]){
    expect(generar([g1,grupo])).toHaveLength(0);
  }
  expect(M.tramos([...g1,p(25,1)])).toHaveLength(2);
});
test('un registro antiguo solo enlaza vecinos cortos alineados, sin inventar sus horas',()=>{
  const datos=[0,1].map(orden=>({orden,antiguo:true}));
  expect(C.calcular([g1,[p(15),p(35)]],datos)[0].segundos).toBeNull();
  expect(C.calcular([g1,[p(150),p(175)]],datos)).toHaveLength(0);
  expect(C.calcular([g1,[p(15),p(0)]],datos)).toHaveLength(0);
});
test('sigue la curva sin recortar por el interior y respeta el sentido único',()=>{
  const pts=[[-25,0],[20,0],[50,25],[80,0],[125,0]];
  const vias=[[1,1,40,[0,1,2,3,4]]],red=grafo(pts,vias);
  const [e]=generar([g1,[p(100,16),p(120,18)]],{},red);
  expect(e.m).toBeGreaterThan(110);
  expect(e.linea.some(q=>q[1]*111320>20)).toBe(true);
  expect(generar([[p(120),p(100,2)],[p(0,16),p(-20,18)]],{},red)).toHaveLength(0);
});
test('un paso elevado no es un cruce y se respetan los giros prohibidos',()=>{
  const pts=[[-20,0],[60,0],[60,0],[60,90]];
  const grupos=[g1,[p(60,16,60),p(60,18,80)]];
  const vias=[[1,1,40,[0,1]],[2,1,40,[2,3]]];
  expect(generar(grupos,{},grafo(pts,vias))).toHaveLength(0);
  vias[1][3]=[1,3];
  expect(generar(grupos,{},grafo(pts,vias))).toHaveLength(1);
  expect(generar(grupos,{},grafo(pts,vias,[[1,1,2,0]]))).toHaveLength(0);
});
test('dos alternativas de igual longitud dejan un corte sin inventar cuál se tomó',()=>{
  const pts=[[-25,0],[30,0],[70,32],[70,-32],[110,0],[165,0]];
  const vias=[[1,1,40,[0,1]],[2,1,40,[1,2,4]],[3,1,40,[1,3,4]],[4,1,40,[4,5]]];
  expect(generar([g1,[p(140,22),p(155,24)]],{},grafo(pts,vias))).toHaveLength(0);
});
test('itinerario importado en otra ciudad, sin atajar sobre su segunda vuelta',()=>{
  const linea=[p(-30),p(30),p(60,0,22),p(90),p(150)].map(q=>q.slice(0,2));
  const grupos=[g1,[p(110,25),p(130,27)]];
  expect(generar(grupos,{},null,linea)[0].m).toBeGreaterThan(110);
  expect(generar(grupos,{},null,[...linea,...linea])).toEqual([]);
});
test('espera al sentido de marcha del tramo siguiente y lo conserva al simplificar',()=>{
  const inicio=[p(-10,0),p(0,2)],fin=[p(20,5),p(30,6),p(40,8)];
  expect(generar([inicio,[fin[0]]])).toEqual([]);
  const datos=C.extremos([inicio,fin],{});
  expect(C.calcular([inicio,[fin[0],fin[2]]],datos)).toHaveLength(1);
  expect(datos[1].alEmpezar).toEqual([1,0]);
});
test('la red disponible sin conexión reconstruye un corte simulado en Ourense',()=>{
  const ruta=require('node:path').resolve(__dirname,'../web-remote/rutas/red-ourense.bin');
  const datos=require('node:fs').readFileSync(ruta);
  const red=R.crear(JSON.parse(require('node:zlib').gunzipSync(datos)));
  const grupos=[[[-7.862868,42.316815,0,5],[-7.862862,42.316985,2000,5]],
    [[-7.862305,42.320183,48000,5],[-7.862319,42.320362,50000,5]]];
  const [e]=generar(grupos,{},red);
  expect(e.m).toBeGreaterThan(400);
  expect(e.m).toBeLessThan(430);
  expect(e.linea.length).toBeGreaterThan(6);
});

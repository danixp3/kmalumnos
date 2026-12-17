const E=require('../renderer/zonas-gps');
const Z=require('../web-remote/rutas/zonas');
const M=require('../web-remote/rutas/motor');
const p=(x,y=0)=>[x/111320,y/111320];
const rect=(x,a)=>[p(x,-10),p(a,-10),p(a,10),p(x,10)];
const calle={id:1,nombre:'Mayor',coords:[p(0),p(100)]};
const zona={tipo:'zonaGPS',nombre:'Centro',version:1,vias:[calle]};
const motor=Z.seguimiento(zona);
const gps=(x,y=0,t=x*100,a=4)=>[...p(x,y),t,a];
const avance=lecturas=>motor.resumen(motor.registrar(lecturas)).porcentaje;
test('unión exacta de dos terrenos solapados y un tercero independiente',()=>{
  const terrenos=[rect(10,40),rect(35,60),rect(80,90)].map(ps=>({ps,calles:[calle]}));
  const vias=E.reunir({terrenos,extras:[],omitidas:[]});
  expect(vias).toHaveLength(2);
  expect(vias.map(v=>Math.round(Z.longitud(v.coords)))).toEqual([50,10]);
  expect(E.reunir({terrenos,extras:[calle],omitidas:[]})).toEqual([calle]);
  expect(E.reunir({terrenos,extras:[],omitidas:[1]})).toEqual([]);
});
test('recorta al entrar y salir de un perímetro cóncavo y conserva las curvas',()=>{
  const ps=[p(0,-10),p(25,-10),p(25,5),p(40,5),p(40,-10),p(70,-10),p(70,10),p(0,10)];
  E.comprobar(ps);
  const tramos=E.recortar([p(-5),p(12,1),p(20),p(80)],[ps]);
  expect(tramos).toHaveLength(2);
  expect(tramos[0]).toContainEqual(p(12,1));
  expect(Z.longitud(tramos[1])).toBeCloseTo(30);
  expect(()=>E.comprobar([p(0),p(10,10),p(10),p(0,10)])).toThrow(/cruza/);
});
test('exporta solo calles válidas y sin metadatos personales',()=>{
  expect(Z.validar({...zona,alumno_id:5})).toEqual({...zona,vias:[{nombre:'Mayor',coords:calle.coords}]});
  for(const coords of [[],[p(0),p(1)],[[1,Infinity],p(1)],[[20,91],p(1)],[[0,0,100],p(10)],[[0,0],[12,20]]]){
    expect(()=>Z.validar({...zona,vias:[{nombre:'',coords}]})).toThrow();
  }
});
test('no cuentan un cruce, una parada, una calle distante ni huecos sin señal',()=>{
  for(const t of [[gps(10,-20,0),gps(10,20,4000)],[gps(0),gps(0,0,5000)],[gps(0,14),gps(40,14)],
    [gps(0),gps(80)],[gps(0),gps(40,0,13000)],[gps(0),gps(40,0,4000,28)],[gps(40),gps(0)]]){
    expect(avance(t)).toBe(0);
  }
  expect(M.tramos([gps(0),gps(40)],[1000]).map(motor.registrar)).toEqual([{},{}]);
});
test('progreso por longitud, repetición sin duplicar, sentido inverso y varias prácticas',()=>{
  const una=motor.registrar([gps(0),gps(40)]);
  const dos=motor.registrar([gps(100,0,0),gps(60,0,4000),gps(40,0,6000)]);
  expect(motor.resumen(motor.combinar({},[una,una])).porcentaje).toBe(40);
  expect(motor.resumen(motor.combinar({},[una,dos])).porcentaje).toBe(100);
  expect(motor.resumen(una).pendientes.get('Mayor').metros).toBeCloseTo(60);
  expect(avance([gps(0),gps(5),gps(10),gps(15),gps(20)])).toBe(20);
});
test('dos calles paralelas a 8 m no se completan a la vez',()=>{
  const otro=Z.seguimiento({vias:[calle,{nombre:'Menor',coords:[p(0,8),p(100,8)]}]});
  const r=otro.resumen(otro.registrar([gps(0,1),gps(50,1),gps(100,1)]));
  expect(r.porcentaje).toBe(50);expect([...r.pendientes.keys()]).toEqual(['Menor']);
  const ambiguo=otro.registrar([gps(0,4),gps(50,4),gps(100,4)]);
  expect(otro.resumen(ambiguo).porcentaje).toBe(0);
});
test('las consultas de cartografía tienen límites aunque se invoquen por IPC',()=>{
  const {callesZona}=require('../db/rutas');
  for(const b of [[0,0,4,4],[0,0,0,0],[null,2,3,4],[]])expect(()=>callesZona(b)).toThrow();
});

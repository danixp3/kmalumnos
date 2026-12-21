const P=require('../web-remote/rutas/progreso');
const B=require('../web-remote/rutas/barrios');
const E=require('../web-remote/rutas/editor-zonas');
const Z=require('../web-remote/rutas/zonas');
const S=require('../web-remote/rutas/zonas-sync');
const coord=(x,y=0)=>[x/111320,y/111320];
const zona=(id,a,b,y=0)=>({id,datos:{nombre:id,vias:[{nombre:'Mayor',coords:[coord(a,y),coord(b,y)]}]}});
const gps=xs=>xs.map((x,i)=>[...coord(x),i*2000,4]);
const zonas=[zona('norte',0,60),zona('centro',40,100),zona('sur',100,140)];
const sesion=(id,xs,lista=zonas)=>({id,datos:{zonasLocales:P.medir(lista,[gps(xs)])}});
const antigua=(...tramos)=>({tipo:'sesion',id:'gps-local',datos:{inicio:10000,fecha:'2026-12-10',tramos}});
test('el mapa recupera la geometría anterior sin modificar la práctica ni duplicar metros',()=>{
  const fila=antigua([coord(0),coord(140),coord(0)]);
  const copia=JSON.stringify(fila);
  expect(P.resumen(zonas,[fila]).metros).toBe(0);
  const filas=P.recuperar(zonas,[fila]);
  const r=P.resumen(zonas,filas);
  expect(r.porcentaje).toBe(100);
  expect(r.practicas).toBe(1);
  expect(r.recuperadas).toBe(1);
  expect(r.calles.get('Mayor').max).toBe(2);
  expect(P.resumen(zonas,filas,'centro').porcentaje).toBe(100);
  expect(JSON.stringify(fila)).toBe(copia);
  expect(P.resumen(zonas,[...filas,sesion('otra',[0,30,60])]).porcentaje).toBe(100);
});
test('las pausas, calles paralelas, cruces, bajas y uniones estimadas no acreditan el paso',()=>{
  const z=[zona('A',0,20)];
  for(const fila of [antigua([coord(0),coord(7)],[coord(13),coord(20)]),
    antigua([coord(0,8),coord(20,8)]),antigua([coord(10,-20),coord(10,20)]),
    antigua([coord(0),coord(240)]),antigua([coord(0)],[coord(20)]),
    {...antigua(),datos:{estimados:[[coord(0),coord(20)]],calles:['Mayor']}},
    {...antigua([coord(0),coord(20)]),deleted:true},{...antigua([coord(0),coord(20)]),retirada:true},
    {...antigua([coord(0),coord(20)]),tipo:'avanceGPS'}]){
    expect(P.resumen(z,P.recuperar(z,[fila])).metros).toBe(0);
  }
});
test('conserva la medida original y recupera solo el diseño posterior aunque la práctica ya midiera otras zonas',()=>{
  const fila=antigua([coord(0),coord(140)]);
  fila.datos.zonasLocales=[{id:'norte',cobertura:[{}]}];
  const lista=zonas.map((z,i)=>({...z,updated_at:new Date(i===1?5000:20000).toISOString()}));
  const filas=P.recuperar(lista,[fila]);
  expect(filas[0].recuperadas.map(g=>g.id)).toEqual(['sur']);
  expect(P.resumen(lista,filas,'sur').porcentaje).toBe(100);
  expect(P.resumen(lista,filas,'norte').metros).toBe(0);
});
test('nombres guardados, ambiguos y manuales. Los contornos admiten edición',()=>{
  expect(B.buscar('Centro')).toHaveLength(2);
  expect(B.buscar('Centro','Xinzo de Limia')).toHaveLength(1);
  expect(B.buscar('BARRIO DE O VINTEUN')[0].nombre).toBe('O Vinteún');
  expect(B.buscar('Circuito 2')).toEqual([]);
  const cajas=JSON.parse(require('node:zlib').gunzipSync(require('node:fs').readFileSync('web-remote/rutas/calles-barrios.bin')));
  expect(B.catalogo()).toHaveLength(40);
  expect(B.buscar('Centro','Ourense')).toHaveLength(1);
  expect(B.buscar('Jefatura','Ourense')[0].radio).toBeGreaterThan(0);
  for(const barrio of B.catalogo()){
    const ps=B.contorno(barrio);
    E.comprobar(ps);
    const [[,calles]]=cajas.filter(([[o,s,e,n]])=>ps.every(([x,y])=>x>=o&&x<=e&&y>=s&&y<=n));
    expect(calles.some(([,nombre,c])=>nombre&&E.recortar(c,[ps]).length)).toBe(true);
  }
});
test('tres zonas en una clase libre, ida y vuelta sin duplicar los 20 m de solape',()=>{
  const r=sesion('una',[0,20,40,60,80,100,120,140,120,100,80,60,40,20,0]);
  expect(r.datos.zonasLocales).toHaveLength(3);
  const a=P.resumen(zonas,[r]);
  expect(a.porcentaje).toBe(100);
  expect(Math.round(a.total)).toBe(140);
  expect(a.practicas).toBe(1);
  expect(a.calles.get('Mayor').max).toBe(2);
  expect(Math.round(a.repetidos)).toBe(140);
  expect(P.resumen(zonas,[r,{...r,id:'otra'}]).porcentaje).toBe(100);
  expect(P.resumen(zonas,[{...r,retirada:true}]).porcentaje).toBe(0);
});
test('editar límites, invertir geometría y conservar solo la parte común del avance',()=>{
  const antigua={...zona('antes',0,100),archivada:true};
  const filas=[sesion('primera',[0,20,40,60,80,100],[antigua])];
  const r=P.resumen([antigua,zona('nueva',130,30)],filas);
  expect(r.porcentaje).toBe(70);
  expect(P.resumen([antigua,zona('nueva',0,100,5)],filas).metros).toBe(0);
});
test('secciones parcialmente superpuestas, curvas y calles paralelas',()=>{
  const a=zona('uno',0,63),b=zona('dos',113,28);
  const r=P.resumen([a,b,zona('tres',0,100,8)],[sesion('una',[0,20,40,60],[a])]);
  expect(Math.round(r.total)).toBe(213);
  expect(Math.round(r.metros)).toBe(63);
  const curva=[coord(0),coord(20,40),coord(30,60)];
  a.datos.vias[0].coords=curva;b.datos.vias[0].coords=curva.slice().reverse();
  expect(P.resumen([a,b],[]).total).toBeCloseTo(Z.longitud(curva),4);
});
test('una pausa, un salto de GPS y un cruce transversal no descubren calles',()=>{
  const a=P.medir(zonas,[[[...coord(0),0,4],[...coord(40),16000,4]],gps([0,90]),[[...coord(10,-10),0,4],[...coord(10,10),2000,4]]]);
  expect(a).toEqual([]);
});
test('varias zonas sin elegir plan. Reintento, corrección y retirada sin enviar trazas',async()=>{
  const cuenta='33333333-3333-4333-8333-333333333333';
  const catalogo=zonas.map((z,i)=>({...z,id:String(i).repeat(64)}));
  const registro={...sesion(cuenta,[0,20,40,60,80,100,120,140],catalogo),alumno_id:5,tipo:'sesion',updated_at:'a'};
  const meta=new Map([['catalogoGPS',catalogo]]);
  const db={cuenta,todos:async()=>[registro],leer:async(_,k)=>structuredClone(meta.get(k)),poner:async(_,k,v)=>meta.set(k,structuredClone(v))};
  const remoto=new Map();
  let perder=true;
  const pedir=async(_,op)=>{
    if(op.tipo==='guardar'){
      expect(op.clave).toHaveLength(107);
      if(!op.valor.deleted)expect(Object.keys(op.valor).sort()).toEqual(['marcas','plan']);
      remoto.set(op.clave,op.valor);
      if(perder){perder=false;throw Error('corte')}
    }else return [...remoto].map(([clave,valor])=>({clave,valor}));
  };
  await expect(S.subir(db,pedir)).rejects.toThrow('corte');
  await S.subir(db,pedir);await S.subir(db,pedir);
  expect(remoto.size).toBe(3);
  await S.avances(db,5,pedir);
  const r=P.resumen(catalogo,await S.guardados(db,5));
  expect(r.porcentaje).toBe(100);expect(r.practicas).toBe(1);
  registro.datos.zonasLocales.pop();registro.updated_at='b';
  await S.subir(db,pedir);await S.avances(db,5,pedir);
  expect(Math.round(P.resumen(catalogo,await S.guardados(db,5)).metros)).toBe(100);
  registro.deleted=true;registro.datos={};
  await S.subir(db,pedir);
  expect([...remoto.values()].every(v=>v.deleted)).toBe(true);
});

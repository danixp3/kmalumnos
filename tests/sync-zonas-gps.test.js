const S=require('../web-remote/rutas/zonas-sync');
const E=require('../renderer/zonas-gps');
const Z=require('../web-remote/rutas/zonas');
const zona={tipo:'zonaGPS',nombre:'Barrio',version:1,vias:[{nombre:'Avenida',coords:[[0,0],[.001,0]]}]};
const cuenta='11111111-1111-4111-8111-111111111111';
function base(){
  const m=new Map();
  return {cuenta,sesiones:[],todos(){return this.sesiones},leer(t,k){return structuredClone(m.get(k))},poner(t,k,v){m.set(k,structuredClone(v))}};
}
test('a mano alzada conserva la entrada de una forma irregular y limita el ruido',()=>{
  const borde=[[0,0],[200,0],[200,180],[120,180],[120,50],[80,50],[80,180],[0,180],[0,0]];
  const ps=[];
  for(let i=1;i<borde.length;i++)for(let j=0;j<90;j++){
    ps.push(Z.interpolar(borde[i-1],borde[i],j/90).map(x=>x/111320));
  }
  const forma=E.manoAlzada(ps);
  expect(forma.length).toBeLessThan(20);
  expect(E.recortar([[-.001,.001],[.003,.001]],[forma])).toHaveLength(2);
  expect(()=>E.manoAlzada([[0,0]])).toThrow();
});
test('se conservan los detalles a mano alzada y por puntos más allá de 64 vértices',()=>{
  const puntos=Array.from({length:256},(_,i)=>{
    const r=(i%2?480:500)/111320,a=i*Math.PI/128;
    return [r*Math.cos(a),r*Math.sin(a)];
  });
  E.comprobar(puntos);
  const libre=E.manoAlzada([...puntos,puntos[0]]);
  expect(libre.length).toBeGreaterThan(200);
  expect(E.recortar([[-.01,0],[.01,0]],[libre])).toHaveLength(1);
  const cruzado=puntos.slice();
  [cruzado[160],cruzado[90]]=[cruzado[90],cruzado[160]];
  expect(()=>E.comprobar(cruzado)).toThrow(/cruza/);
});
test('al recibir la zona propia conserva los límites y oculta la versión remota desactualizada',()=>{
  const propia={id:'nueva',claveOrigen:'gps.z.1',contornos:[[]],datos:zona};
  const anterior={id:'antigua',clave:'gps.z.1',datos:zona};
  const otra={id:'otra',clave:'gps.z.2',datos:zona};
  const [a,b,c]=S.combinar([propia],[anterior,otra]);
  expect(a).toEqual(propia);expect(b.archivada).toBe(true);expect(c).toEqual(otra);
  expect(anterior.archivada).toBeUndefined();
  const recibida={...anterior,id:'nueva',datos:{...zona,entorno:[]}};
  const juntas=S.combinar([propia],[recibida]);
  expect(juntas).toHaveLength(1);
  expect(juntas[0]).toMatchObject({clave:'gps.z.1',contornos:[[]],datos:{entorno:[]}});
});
test('renombrar mantiene la versión, cambiar calles protege el historial anterior',async()=>{
  const db=base(),clave='gps.z.'+cuenta;
  let fila={clave,valor:{...zona,entorno:[]},updated_at:'1'};
  const leer=async()=>[fila];
  global.ZonasGPS=Z;
  expect(await S.catalogo(db,leer)).toBe(true);
  const [antes]=await S.vigentes(db);
  expect(await S.catalogo(db,leer)).toBe(false);
  fila.valor.nombre='Otro';fila.updated_at='2';
  await S.catalogo(db,leer);
  expect((await S.vigentes(db))[0].id).toBe(antes.id);
  fila.valor.vias=[{nombre:'Otra',coords:[[1,0],[1,.001]]}];fila.updated_at='3';
  await S.catalogo(db,leer);
  const [vieja,nueva]=await S.vigentes(db);
  expect(vieja.archivada).toBe(true);expect(nueva.id).not.toBe(vieja.id);
  delete global.ZonasGPS;
});
test('reintento, corrección, plazos y separación de datos sin enviar la traza',async()=>{
  const db=base(),nube=new Map(),plan=await S.version(cuenta,zona);
  const peticion=async(_,op)=>{
    if(op.tipo==='guardar'){nube.set(op.clave,op.valor);return []}
    return [...nube].filter(([k])=>k.startsWith(op.prefijo)).map(([clave,valor])=>({clave,valor}));
  };
  const registro={id:cuenta,alumno_id:1,tipo:'sesion',datos:{plan,cobertura:[{0:7},{0:8,1:11}],tramos:[[[0,0]]],marcas:{nombre:'oculto'}},updated_at:'1'};
  db.sesiones.push(registro);
  db.poner('meta','catalogoGPS',[{id:plan,datos:zona}]);
  await expect(S.subir(db,async()=>{throw Error('offline')})).rejects.toThrow();
  await S.subir(db,peticion);await S.subir(db,peticion);
  expect([...nube.values()]).toEqual([{plan,marcas:{0:15,1:11}}]);
  await S.avances(db,1,peticion);await S.avances(db,2,peticion);
  expect(await S.guardados(db,2)).toEqual([]);
  expect(await S.guardados({...db,cuenta:'otra'},1)).toEqual([]);
  expect(await S.guardados(db,1)).toHaveLength(1);
  registro.datos.cobertura=[];registro.updated_at='2';
  await S.subir(db,peticion);
  expect([...nube.values()]).toEqual([{plan,marcas:{}}]);
  registro.retirada=true;registro.datos={};
  await S.subir(db,peticion);
  expect([...nube.values()]).toEqual([{deleted:true}]);
  await S.avances(db,1,peticion);expect(await S.guardados(db,1)).toEqual([]);
});
test('varias páginas, dos dispositivos y más de 100 prácticas',async()=>{
  const db=base(),plan=await S.version(cuenta,zona);
  const prefijo=await S.prefijo(db,8);
  const filas=Array.from({length:105},(_,i)=>({clave:prefijo+String(i).padStart(36,'0'),valor:{plan,marcas:{0:1}}}));
  await S.avances(db,8,async(_,op)=>filas.slice(op.desde,op.desde+50));
  expect(await S.guardados(db,8)).toHaveLength(105);
});
test('una copia idéntica se vincula una sola vez y las ajenas quedan locales',()=>{
  const ids=S.equivalencias([{id:'plan',datos:zona}],[{id:'uno',tipo:'zonaGPS',datos:zona},{id:'dos',tipo:'zonaGPS',datos:{...zona,nombre:'otra'}}]);
  expect([...ids]).toEqual([['uno','plan']]);
});

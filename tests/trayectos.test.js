const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const directorio=path.join(__dirname,'..','web-remote');
const codigo=['motor','mapa','ciudades','trayectos'].map(f=>fs.readFileSync(path.join(directorio,'rutas',f+'.js'),'utf8')).join('\n');
const {MotorRuta:M,MapaRuta:mapa,MapasCiudad:ciudades,Trayectos:T}=vm.runInNewContext(
  codigo+'\n;({MotorRuta,MapaRuta,MapasCiudad,Trayectos})',
  {SERVICIO_RUTAS:'',TextDecoder,crypto:require('node:crypto').webcrypto});
const archivo=fs.readFileSync(path.join(directorio,'mapas','xinzo-ourense.bin'));
const datos=()=>archivo.buffer.slice(archivo.byteOffset,archivo.byteOffset+archivo.length);
test('el mapa incluye viales en ambos extremos y en la A-52, separados de los otros mapas',async()=>{
  const {pares,area}=await T.paquete(datos());
  const tabla=new Map(pares);
  expect(tabla.size).toBe(pares.length);
  for(const punto of [...T.xinzo.puntos,[-7.805617,42.20697]]){
    expect(mapa.cubierto(punto,[area])).toBe(true);
    for(let z=8;z<=14;z++){
      const pieza=tabla.get('eje/'+z+'/'+mapa.xyz(punto,z).join('/'));
      expect(new Uint8Array(pieza)[0]).toBe(26);
    }
  }
  expect(mapa.cubierto([-3.7,40.4],[area])).toBe(false);
  const clasificar=T.clasificador(T.xinzo,tabla.get('red/xinzo-ourense'));
  expect(clasificar([-7.805617,42.20697])).toBe('autovia');
  expect(clasificar(T.xinzo.puntos[0])).toBe('origen');
  expect(clasificar(T.xinzo.puntos[1])).toBe('destino');
});
test('el paquete truncado o alterado se rechaza antes de guardar',async()=>{
  await expect(T.paquete(datos().slice(0,200))).rejects.toThrow(/incompleta/);
  const copia=datos();new Uint8Array(copia)[400]^=1;
  await expect(T.paquete(copia)).rejects.toThrow(/incompleta/);
});
const pueblo={nombre:'Pueblo',puntos:[[-7.72,42.06]]},ciudad={nombre:'Ciudad',puntos:[[-7.86,42.34]]};
test('el trayecto sigue la parada intermedia sin dar por descargado todo el rectángulo',()=>{
  const via={nombre:'Vía',puntos:[[-7.72,42.33]]};
  const area=T.crear([pueblo,via,ciudad]);
  expect(mapa.cubierto(via.puntos[0],[area])).toBe(true);
  expect(mapa.cubierto([-7.86,42.06],[area])).toBe(false);
  const claves=ciudades.piezas(area);
  expect(claves.length).toBeLessThanOrEqual(450);
  expect(new Set(claves).size).toBe(claves.length);
});
test('un circuito de Windows incluye una vuelta diferente sin añadirla como destino',()=>{
  const vuelta=[-7.94,42.25];
  const area=T.crear([pueblo,ciudad],[pueblo.puntos[0],ciudad.puntos[0],vuelta,pueblo.puntos[0]]);
  expect(mapa.cubierto(vuelta,[area])).toBe(true);
  expect(area.trayecto.destino).toBe('Ciudad');
  expect(area.trayecto.puntos.length).toBe(2);
});
test('rechaza extremos iguales y tamaños excesivos',()=>{
  expect(()=>T.crear([pueblo,pueblo])).toThrow(/localidades distintas/);
  expect(()=>ciudades.piezas(T.crear([pueblo,{nombre:'Lejos',puntos:[[3.5,42.5]]}]))).toThrow(/grande|largo/);
});
const g=(x,t,precision=5)=>[x/111320,0,t*1000,precision];
const medir=grupo=>T.medir(grupo,()=> 'autovia');
test('un salto, mala precisión o un intervalo negativo no suman tiempos ni metros',()=>{
  for(const b of [g(10,-1),g(10,31),g(10,1,39),g(150,1),g(260,12)]){
    expect(medir([g(0,0),b])).toHaveLength(0);
  }
  const grupos=M.tramos([g(0,0),g(10,1),g(80,10),g(90,11)],[5000]);
  expect(T.resumen(grupos.map(medir))).toMatchObject({ms:2000,m:20});
});
test('una vía transversal sobre un puente no cuenta como autovía',()=>{
  const f=T.clasificador(T.xinzo,[['autovia',[[0,0],[.001,0]]]]);
  expect(f([.0005,0],[.0005,.0002])).toBe('transito');
  expect(f([.0005,0],[.0003,0])).toBe('autovia');
});
const partes=(...tipos)=>tipos.map((tipo,i)=>({tipo,m:70,ms:6000,corte:i===0}));
test('ida y vuelta se reconoce en los dos sentidos y permite retirar un tramo',()=>{
  const ida=partes('origen','enlace','autovia','enlace','destino');
  const vuelta=partes('destino','enlace','autovia','enlace','origen');
  expect(T.descripcion(T.xinzo,T.resumen([ida,vuelta]))).toBe('Ida y vuelta');
  expect(T.descripcion(T.xinzo,T.resumen([vuelta]))).toBe('Ourense → Xinzo de Limia');
  expect(T.descripcion(T.xinzo,T.resumen([partes('destino')]))).toBe('Ourense');
  expect(T.resumen([vuelta,ida])).toMatchObject({entradas:2,salidas:2,m:700,ms:60000});
  expect(T.resumen([ida])).toMatchObject({entradas:1,salidas:1,m:350,ms:30000});
});
test('no inventar incorporaciones o salidas por una pausa o una detección fugaz',()=>{
  const tramo=partes('autovia','enlace','autovia');
  tramo[1].m=12;
  expect(T.resumen([partes('enlace'),tramo,partes('enlace')])).toMatchObject({entradas:0,salidas:0});
});

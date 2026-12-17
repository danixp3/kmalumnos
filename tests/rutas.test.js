const M=require('../web-remote/rutas/motor');
const a=[-7.86,42.33],b=[-7.859,42.33],c=[-7.858,42.33];
const rotonda={id:'rotonda',coords:[b],zonaHistorica:'Centro'};
const salida={id:'salida',coords:[a,b,c]};
const sesion=(inicio,valor)=>({inicio,visitas:['salida'],marcas:{salida:valor}});
test('la valoración de la maniobra se conserva entre visitas y es independiente del lugar',()=>{
  const lista=[sesion(1,'repetir'),sesion(2),{inicio:3,visitas:['rotonda'],marcas:{rotonda:'bien'}}];
  expect(M.estado(salida,lista)).toMatchObject({veces:2,estado:'Reforzar'});
  expect(M.estado(rotonda,lista).estado).toBe('Dominado');
  expect(M.estado(salida,[sesion(4,'bien'),...lista]).estado).toBe('Dominado');
  expect(M.estado(rotonda,[],['Centro']).estado).toBe('Visitado');
  expect(M.estado(salida,[],['Centro']).estado).toBe('Pendiente');
});
test('la maniobra exige pasar por entrada y salida en orden',()=>{
  expect(M.paso([a,b,c],salida)).toBe(true);
  expect(M.paso([c,b,a],salida)).toBe(false);
  expect(M.paso([a,c],rotonda)).toBe(false);
});
test('el mapa simplificado descarta horas, conserva giros y separa pausas y huecos',()=>{
  const t=[[...a,1],[...b,2],[...c,3],[...c,4],[...c,40000]];
  expect(M.simplificar(t)).toEqual([a,c]);
  expect(M.simplificar([a,[b[0],42.335],c])).toHaveLength(3);
  expect(M.tramos(t,[4]).map(g=>g.length)).toEqual([3,1,1]);
});
test('se mantiene el plan ante desvíos',()=>{
  const r={linea:[a,b,c],giros:[{i:1,texto:'Gira'}]};
  expect(M.guia(r,a).texto).toBe('Gira');
  expect(M.guia(r,[0,0]).desvio).toBe(true);
});
const opciones={inicio:{coords:[a]},fin:{coords:[c]},candidatos:[rotonda,salida],sesiones:[sesion(1,'repetir')],zonas:[],minutos:45,margen:5,calculo:async ps=>({min:ps.length*13})};
test('el generador adapta 45 y 60 min y respeta la prioridad',async()=>{
  expect((await M.sugerir({...opciones,modo:'nuevo'})).paradas[1]).toBe(rotonda);
  expect((await M.sugerir({...opciones,modo:'refuerzo'})).paradas[1]).toBe(salida);
  expect((await M.sugerir({...opciones,minutos:60})).paradas).toHaveLength(4);
  expect((await M.sugerir({...opciones,sesiones:[sesion(2,'bien')]})).paradas).not.toContain(salida);
  await expect(M.sugerir({...opciones,minutos:20})).rejects.toThrow('margen');
});
test('el cálculo envía solo coordenadas, sin identificar alumnos',async()=>{
  const p=jest.fn(async()=>({trip:{summary:{length:2,time:130},legs:[{shape:'????',maneuvers:[]}]}}));
  expect(await M.calcular([rotonda,salida],p)).toMatchObject({km:2,min:3});
  expect(p.mock.calls[0][0].locations).toHaveLength(4);
  expect(JSON.stringify(p.mock.calls)).not.toContain('rotonda');
});
test('seis meses desde aprobado o baja y suspensión del plazo al volver a prácticas',()=>{
  expect(M.vence({estado:'apto',fecha_fin:'2026-08-31'},null,'2026-09-10')).toBe('2027-02-28');
  expect(M.vence({estado:'baja',fecha_baja:'2026-12-15'},null,'2026-12-16')).toBe('2027-06-15');
  for(const estado of ['apto_teorico','no_apto','inactivo','en_practicas'])
    expect(M.vence({estado},'2027-06-15','2026-12-20')).toBeNull();
});

test('las coordenadas inválidas y las maniobras con más de 64 ubicaciones no salen hacia el servidor',async()=>{
  const peticion=jest.fn();
  await expect(M.calcular([{coords:[a]},{coords:[[Infinity,20]]}],peticion)).rejects.toThrow('mapa');
  await expect(M.calcular([{coords:Array(64).fill(a)},rotonda],peticion)).rejects.toThrow('64');
  expect(peticion).not.toHaveBeenCalled();
});
test('la siguiente indicación incluye distancia por carretera y se omite al desviarse',()=>{
  const r={linea:[a,b,c],giros:[{i:2,texto:'Salida'}]};
  const g=M.guia(r,a);
  expect(g.metros).toBeGreaterThan(155);
  expect(g.metros).toBeLessThan(175);
  expect(M.guia(r,[0,0]).metros).toBeUndefined();
});
test('una parada inaccesible no invalida toda la sugerencia y se respeta la cancelación',async()=>{
  const calculo=jest.fn(async ps=>{
    if(ps.includes(rotonda))throw Object.assign(Error(),{sinRuta:true});
    return {min:ps.length*7}
  });
  const r=await M.sugerir({...opciones,modo:'nuevo',calculo});
  expect(r.paradas).toEqual([opciones.inicio,salida,opciones.fin]);
  const cancelada=await M.sugerir({...opciones,calculo,vigente:()=>false});
  expect(cancelada.paradas).toHaveLength(2);
});

test('una vuelta a la salida no adelanta el destino en el primer cruce ni retrocede al final',()=>{
  const r={linea:[a,b,c,b,a],giros:[{i:2,texto:'Gira'},{i:4,texto:'Fin'}]};
  expect(M.guia(r,b).texto).toBe('Gira');
  expect(M.guia(r,b,3)).toMatchObject({i:3,texto:'Fin'});
  expect(M.guia(r,a,3)).toMatchObject({i:4,texto:'Fin',metros:0});
  expect(M.guia(r,[1,1],3)).toMatchObject({desvio:true,i:3});
});

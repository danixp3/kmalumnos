// Se ejecuta dentro de prueba-rutas-ui.cjs, sin servicios externos.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const captura=async(page,s)=>{
  if(!process.env.CAPTURA_RUTAS)return;
  await page.waitForTimeout(650);
  await page.screenshot({path:process.env.CAPTURA_RUTAS+s+'.png'});
};
async function editar(page){
  const [x,y]=[-7.86593,42.33754];
  const calles=[0,1].map(i=>({id:i+1,nombre:'Calle '+i,coords:[[x+i*.001,y-.001],[x+i*.001,y+.001]]}));
  await page.exposeFunction('buscarCalles',b=>process.env.ZONAS_REALES?require('../db/rutas').callesZona(b):calles);
  await page.evaluate(({x,y})=>{
    window.api.callesZona=buscarCalles;
    vista.map.jumpTo({center:[x,y],zoom:16});
    window.pulsar=(a,b)=>vista.map.fire('click',{lngLat:new maplibregl.LngLat(a,b),originalEvent:{target:vista.map.getCanvas()}});
  },{x,y});
  await page.click('#rt-zonas');
  await page.fill('#zg-nombre','Centro');
  const terreno=async(a,b)=>{
    await page.evaluate(({x,y,a,b})=>{
      for(const [u,v] of [[a,-.00075],[b,-.00075],[b,.00075],[a,.00075]])pulsar(x+u,y+v);
    },{x,y,a,b});
    await page.click('#zg-cerrar');
    await page.waitForFunction(()=>!document.querySelector('#zg-dibujar').hidden);
  };
  await terreno(-.0006,.00055);
  const resumen=()=>page.textContent('#zg-resumen');
  const primero=await resumen();
  await require('./prueba-satelite.cjs')(page,'editor');
  assert.equal(await resumen(),primero);
  await page.evaluate(({x,y})=>pulsar(x,y+.0003),{x,y});
  await page.waitForFunction(t=>document.querySelector('#zg-resumen').textContent!==t,primero);
  await page.click('#zg-atras');
  assert.equal(await resumen(),primero);
  await page.evaluate(({x,y})=>pulsar(x+.001,y+.0002),{x,y});
  if(!process.env.ZONAS_REALES){
    await page.waitForFunction(()=>document.querySelector('#zg-resumen').textContent.includes('2 tramos'));
  }
  await page.click('#zg-dibujar');
  if(process.env.ZONAS_REALES)await terreno(-.0038,-.0003);
  else await terreno(.0003,.0015);
  assert.match(await resumen(),/2 terrenos/);
  await page.click('#zg-guardar');
  await page.getByText('Zona guardada en este equipo').waitFor();
  const id=await page.inputValue('#zg-lista');
  await page.selectOption('#zg-lista','');
  await page.selectOption('#zg-lista',id);
  assert.match(await resumen(),/2 terrenos/);
  await page.click('#zg-terrenos summary');
  await page.locator('#zg-terrenos .rt-row button').first().click();
  await page.click('#zg-cerrar');
  await page.waitForFunction(()=>!document.querySelector('#zg-dibujar').hidden);
  await page.locator('#zg-terrenos .rt-row button').last().click();
  assert.match(await resumen(),/1 terreno/);
  await page.click('#zg-atras');
  await page.click('#zg-guardar');
  await page.getByText('Zona guardada en este equipo').waitFor();
  await page.selectOption('#zg-lista','');
  await page.selectOption('#zg-lista',id);
  await page.click('#zg-terrenos summary');
  await page.locator('.rt-panel').evaluate(p=>p.scrollTop=0);
  for(const tema of ['claro','oscuro','negro']){
    await page.evaluate(t=>document.body.dataset.theme=t,tema);
    await captura(page,'zona-'+tema);
    assert.ok(await page.locator('.rt-panel').evaluate(p=>p.scrollWidth<=p.clientWidth+1));
  }
  const descarga=page.waitForEvent('download');
  await page.click('#zg-exportar');
  const archivo=await (await descarga).path();
  const zona=JSON.parse(fs.readFileSync(archivo,'utf8'));
  if(process.env.ZONA_PRUEBA&&process.env.ZONAS_REALES)fs.copyFileSync(archivo,process.env.ZONA_PRUEBA,fs.constants.COPYFILE_EXCL);
  assert.deepEqual(Object.keys(zona).sort(),['nombre','tipo','version','vias']);
  await page.click('#rt-itinerario');
  assert.equal(await page.inputValue('#rt-nombre'),'Ejercicio');
  return archivo;
}
async function conducir(page,archivo){
  await page.setViewportSize({width:390,height:780});
  await page.evaluate(async()=>{
    S.flujo=null;S.fecha=S.hoy=fechaLocal();
    S.vehiculos=[{id:2,nombre:'Coche',matricula:'Prueba'}];
    document.getElementById('app').hidden=false;
    abrirIniciar({alumno_id:1,vehiculo_id:2});
    await RutaMovil.abrir();
  });
  for(let i=0;i<2;i++){
    await page.locator('#rt-importar').setInputFiles(archivo);
    await page.waitForFunction(()=>!document.querySelector('#rt-importar').disabled);
    await page.getByText('Zona importada',{exact:true}).waitFor();
  }
  assert.equal(await page.locator('#rt-lista .fila-sub').filter({hasText:'Zona GPS'}).count(),1);
  await page.getByText('Usar en esta práctica').click();
  assert.match(await page.textContent('#rt-resumen'),/^0 %/);
  await page.evaluate(async()=>{
    const db=DatosRuta.para(cuentaActual());
    const r=(await db.leer('meta','portatiles')).find(x=>x.tipo==='zonaGPS');
    window.zonaPrueba=r;
    if(S.iniciar.plan!==r.id)throw Error('Zona no seleccionada');
    const t=Date.now()-15000;
    const puntos=Array.from({length:14},(_,i)=>[-7.86593,42.3368+i*.0001,t+i*1000,4]);
    window.Capacitor={Plugins:{Gps:{iniciar:async()=>{},detener:async()=>{},leer:async()=>({puntos})}}};
    S.flujo={alumno_id:1,profesor_id:1,fecha:fechaLocal(),inicio_ms:t};
    RutaMovil.iniciar(S.flujo,S.iniciar);
    await RutaMovil.abrir(S.flujo);
  });
  await page.waitForFunction(()=>/^[1-9]/.test(document.querySelector('.rt-info').innerText));
  const pct=await page.textContent('.rt-info span:first-child');
  assert.match(pct,/Faltan/);
  for(const [width,height] of [[390,780],[320,568],[667,375],[800,1100]]){
    await page.setViewportSize({width,height});
    await captura(page,'avance-'+width);
    assert.ok(await page.locator('.rt-panel').evaluate(p=>p.scrollWidth<=p.clientWidth+1));
  }
  await page.setViewportSize({width:390,height:780});
  await page.click('.zg-ver');
  await captura(page,'general');
  await page.click('.zg-faltan');await page.locator('.zg-lista button').first().click();
  await captura(page,'pendientes');
  await page.click('.rt-cab button');
  await page.evaluate(async()=>{S.flujo.cerrada=true;await RutaMovil.finalizar(S.flujo)});
  assert.equal(await page.textContent('.rt-info span:first-child'),pct);
  await page.click('.rt-panel details summary');
  const tramo=page.locator('.rt-panel details input').first();
  await tramo.uncheck();assert.match(await page.textContent('.rt-info span:first-child'),/^0 %/);
  await tramo.check();await page.click('#rt-ok');await page.waitForSelector('#rt-ok',{state:'detached'});
  await page.evaluate(async()=>{
    S.flujo=null;await RutaMovil.preparar(S.iniciar);
  });
  assert.equal(parseInt(await page.textContent('#rt-resumen')),parseInt(pct));
  await page.evaluate(async()=>{
    const real=zonaPrueba.datos.vias.some(v=>v.nombre==='Rúa Doutor Fleming');
    const puntos=Array.from({length:14},(_,i)=>[real?-7.86727-i*.000015:-7.86493,42.3368+i*.0001,Date.now()-15000+i*1000,4]);
    window.Capacitor.Plugins.Gps.leer=async()=>({puntos});
    const F=S.flujo={alumno_id:1,profesor_id:1,fecha:fechaLocal(),inicio_ms:Date.now()};
    RutaMovil.iniciar(F,S.iniciar);
    F.cerrada=true;
    await RutaMovil.finalizar(F,false);
    S.flujo=null;
    await RutaMovil.preparar(S.iniciar);
    const db=DatosRuta.para(cuentaActual());
    const sesiones=(await db.todos()).filter(r=>r.datos.plan===zonaPrueba.id);
    if(sesiones.length!==2)throw Error('Falta una práctica de la zona');
    const motor=ZonasGPS.seguimiento(zonaPrueba.datos);
    const juntas=motor.resumen(motor.combinar({},sesiones.flatMap(r=>r.datos.cobertura)));
    if(parseInt(document.querySelector('#rt-resumen').textContent)!==juntas.porcentaje)throw Error('El avance no se acumula');
  });
  assert.ok(parseInt(await page.textContent('#rt-resumen'))>parseInt(pct));
  await page.evaluate(async()=>{
    S.alumnos.push({id:9,nombre:'Otro',permiso:'B'});
    fijarAlumnoIniciar(9);await RutaMovil.preparar(S.iniciar);
  });
  await page.selectOption('#rt-asignada',await page.evaluate(()=>zonaPrueba.id));
  assert.match(await page.textContent('#rt-resumen'),/^0 %/);
  console.log('ZONAS GPS OK',pct);
}
module.exports={editar,conducir};

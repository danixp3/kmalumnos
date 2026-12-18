// CORTES_PRUEBA=1 node scripts/rutas-sin-red.cjs. Todo en localhost con cuenta ficticia.
const assert=require('node:assert/strict');
module.exports=async(ctx,p,base)=>{
  await p.click('#rt-xinzo');
  await p.getByText('Mapa listo',{exact:true}).waitFor();
  await p.waitForFunction(async()=>!!await caches.match('/rutas/red-ourense.bin?v=13'));
  await p.evaluate(()=>localStorage.setItem('km_tema','oscuro'));
  await p.close();await ctx.setOffline(true);
  p=await ctx.newPage();p.setDefaultTimeout(12000);
  await p.setViewportSize({width:393,height:852});
  await p.goto(base+'/');
  await p.waitForFunction(()=>RutaMovil.visible());
  async function captura(nombre){
    await p.waitForTimeout(600);
    const mal=await p.evaluate(()=>Array.from(document.querySelectorAll('.rt-panel,.rt-generado,.rt-cortes,.rt-cortes button'))
      .filter(el=>el.offsetWidth&&el.scrollWidth>el.clientWidth+1).map(el=>el.className));
    assert.deepEqual(mal,[]);
    if(process.env.CAPTURA_RUTAS)await p.screenshot({path:process.env.CAPTURA_RUTAS+nombre+'.png'});
  }
  await p.evaluate(async()=>{
    const crear=MapaRuta.crear;
    MapaRuta.crear=(...args)=>{const v=crear(...args);window.mapaPrueba=v.map;return v};
    S.alumnos=[{id:1,nombre:'Prueba',permiso:'B'}];
    Object.defineProperty(navigator,'wakeLock',{configurable:true,value:{request:async()=>({addEventListener(){},release:async()=>{}})}});
    Object.defineProperty(navigator,'geolocation',{configurable:true,value:{watchPosition:f=>{window.emite=f;return 5},clearWatch(){}}});
    const F=S.flujo={alumno_id:1,profesor_id:1,inicio_ms:Date.now()-115000,fecha:fechaLocal(),practica_ids:[12,13],km_inicial:100};
    RutaMovil.iniciar(F,{tipo:'circulacion'});
  });
  await p.waitForFunction(()=>!!window.emite);
  await p.evaluate(async()=>{
    // Dos muestras a cada lado del corte distan menos de 30 s. La ocultación debe separarlas.
    const inicio=S.flujo.inicio_ms;
    const lecturas=[[-7.863495,42.314845,0],[-7.863128,42.315688,10809],[-7.862995,42.316009,14961],
      [-7.862895,42.316311,18779],[-7.862868,42.316815,25088],[-7.862862,42.316985,27191],
      [-7.862305,42.320183,55000],[-7.862319,42.320362,57225],[-7.862333,42.320542,59069],
      [-7.862296,42.320867,65524],[-7.862221,42.321225,76086],[-7.862135,42.321588,85075],
      [-7.862169,42.321905,94541],[-7.862251,42.322444,101240],[-7.862307,42.322802,105706],[-7.862389,42.323341,112405]];
    for(const [longitude,latitude,t] of lecturas){
      if(t===55000){
        const ahora=Date.now;
        Date.now=()=>inicio+30000;
        Object.defineProperty(document,'hidden',{value:true,configurable:true});
        document.dispatchEvent(new Event('visibilitychange'));
        delete document.hidden;Date.now=ahora;
        document.dispatchEvent(new Event('visibilitychange'));
      }
      emite({coords:{longitude,latitude,accuracy:4},timestamp:inicio+t});
    }
    await RutaMovil.abrir(S.flujo);
  });
  await p.waitForFunction(()=>window.mapaPrueba?.getLayer('estimados')&&!!document.querySelector('.rt-generado:not([hidden])'));
  assert.ok(await p.evaluate(()=>mapaPrueba.getPaintProperty('estimados','line-color')!==mapaPrueba.getPaintProperty('real','line-color')));
  await p.click('.rt-cab button');
  await p.evaluate(async()=>{S.flujo.cerrada=true;await RutaMovil.finalizar(S.flujo)});
  await p.waitForSelector('.rt-cortes button');
  assert.match(await p.innerText('.rt-cortes button'),/1 → 2 · 41\d m · 28 s/);
  await p.waitForFunction(()=>mapaPrueba.loaded()&&mapaPrueba.queryRenderedFeatures({layers:['estimados']}).length);
  await captura('union');
  await p.click('.rt-cortes button');
  await captura('detalle');
  await p.evaluate(()=>document.documentElement.dataset.tema='negro');
  await captura('negro-union');
  await p.setViewportSize({width:320,height:568});await captura('estrecho');
  await p.setViewportSize({width:844,height:390});await captura('horizontal');
  await p.evaluate(()=>delete document.documentElement.dataset.tema);
  await p.setViewportSize({width:393,height:852});await captura('claro');
  await p.click('#rt-ok');await p.locator('#rt-ok').waitFor({state:'detached'});
  await p.evaluate(async()=>{
    const F=S.flujo;
    const db=DatosRuta.para(cuentaActual());
    const {datos}=await db.leer('registros',F.gpsId);
    if(datos.tramos.length!==2||datos.tramos.flat().some(p=>p.length!==2)||datos.extremosGPS.length!==2||
      !datos.extremosGPS[1].alEmpezar||datos.extremosGPS[1].pausa||
      datos.visitas.length||F.km_inicial!==100||datos.practicas.length!==2)throw Error('Datos originales alterados');
    await RutaMovil.abrir(F,true);
  });
  await p.waitForSelector('.rt-cortes button');
  await p.locator('details summary').filter({hasText:'Corregir trazado'}).click();
  await p.locator('.rt-panel details input[type=checkbox]').first().uncheck();
  assert.equal(await p.isVisible('.rt-generado'),false);
  assert.equal(await p.isVisible('.rt-cortes'),false);
  await p.click('#rt-ok');await p.locator('#rt-ok').waitFor({state:'detached'});
  await p.evaluate(async()=>{
    const {datos}=await DatosRuta.para(cuentaActual()).leer('registros',S.flujo.gpsId);
    if(datos.tramos.length!==1||datos.extremosGPS.length!==1||datos.extremosGPS[0].orden!==1)throw Error('Corte desalineado');
  });
};

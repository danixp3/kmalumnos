// En prueba-rutas-ui.cjs con el origen aislado y cartografía del paquete móvil.
const assert=require('node:assert/strict');
module.exports=async function probar(page,uid){
  await page.route('**/rest/v1/zonas_gps*',r=>r.abort());
  await page.setViewportSize({width:390,height:780});
  await page.goto('http://localhost:8891/');
  await page.evaluate(async uid=>{
    const crear=MapaRuta.crear;
    MapaRuta.crear=(...args)=>window.vista=crear(...args);
    const token='x.'+btoa(JSON.stringify({sub:uid}))+'.x';
    localStorage.setItem('km_sesion',JSON.stringify({user:{id:uid},refresh_token:'prueba',access_token:token,expires_at:Math.floor(Date.now()/1000)+3600}));
    S.perfil={id:1,nombre:'Docente'};
    S.alumnos=[{id:1,nombre:'Primera',profesor_id:1},{id:2,nombre:'Segunda',profesor_id:1},
      {id:3,nombre:'Otro perfil',profesor_id:2},{id:4,nombre:'Sin asignar',profesor_id:null},
      {id:5,nombre:'Eliminado',profesor_id:1,deleted:true},{id:6,nombre:'Alumno anonimizado',profesor_id:1}];
    S.zonas=['Centro','A Ponte','Circuito 2'];S.hoy=S.fecha=fechaLocal();
    await RutaMovil.comprobarPerfil();RutaMovil.alternar();cerrarHoja();
    await RutaMovil.abrir();
  },uid);
  if(process.env.MAPA_PRUEBA&&process.env.CAPTURA_RUTAS){
    await page.locator('#rt-archivo').setInputFiles(process.env.MAPA_PRUEBA);
    await page.getByText('Mapa importado',{exact:true}).waitFor({timeout:30000});
  }
  await page.click('#rt-mapa-progreso');await page.click('#rt-zonas');
  await page.click('#zg-asistente summary');
  assert.equal(await page.locator('#zg-sugeridas > div').first().locator('button').count(),3);
  await page.getByText('Por delimitar · Dibujar').click();
  assert.equal(await page.inputValue('#zg-nombre'),'Circuito 2');
  await page.click('#zg-asistente summary');
  await page.locator('#zg-sugeridas > div').nth(1).locator('button').first().click();
  await page.getByText('Descartar',{exact:true}).click();
  assert.equal(await page.inputValue('#zg-nombre'),'A Ponte');
  await page.click('#zg-cerrar');
  await page.waitForFunction(()=>document.querySelector('#zg-resumen').textContent.includes('tramos'));
  await page.click('#zg-guardar');
  await page.waitForFunction(()=>document.querySelector('#zg-sync').textContent.includes('guardada en este'));
  await page.click('#zg-asistente summary');
  await page.locator('#zg-sugeridas > div').first().locator('button').first().click();
  await page.waitForTimeout(500); // Segundo uso del mismo botón tras el bloqueo de doble toque.
  await page.click('#zg-cerrar');await page.click('#zg-guardar');
  await page.waitForFunction(()=>document.querySelector('#zg-lista').options.length===3);
  await page.click('.rt-cab button');
  await page.evaluate(async()=>{
    const db=DatosRuta.para(cuentaActual());
    const [zona,otra]=await EditorZonas.locales(db);
    const linea=z=>z.datos.vias.find(v=>v.coords.length===2&&ZonasGPS.longitud(v.coords)>35&&ZonasGPS.longitud(v.coords)<60).coords;
    const [a,b]=linea(zona);
    const t=Date.now()-18000;
    const puntos=[a,b,a].map((p,i)=>[...p,t+4000*i,4]);
    window.siguienteZona=()=>puntos.push(...linea(otra).map((p,i)=>[...p,t+12000+i*4000,4]));
    window.Capacitor={Plugins:{Gps:{iniciar:async()=>{},detener:async()=>{},leer:async()=>({puntos})}}};
    const F=S.flujo={alumno_id:1,profesor_id:1,fecha:fechaLocal(),inicio_ms:t};
    RutaMovil.iniciar(F,{tipo:'circulacion'});
    await RutaMovil.abrir(F);
  });
  await page.waitForFunction(()=>document.querySelector('.rt-info')?.innerText.includes('A Ponte'));
  await page.evaluate(()=>siguienteZona());
  await page.waitForFunction(()=>document.querySelector('.rt-info')?.innerText.includes('Centro'));
  await page.click('.rt-cab button');
  await page.evaluate(async()=>{
    const F=S.flujo;
    F.cerrada=true;await RutaMovil.finalizar(F);
  });
  await page.locator('#zg-nuevos').waitFor();
  await page.locator('#rt-ok').click();
  await page.locator('#rt-ok').waitFor({state:'detached'});
  await page.evaluate(async()=>{
    const F=S.flujo,db=DatosRuta.para(cuentaActual());
    const registro=await db.leer('registros',F.gpsId);
    if(registro?.datos.zonasLocales?.length!==2||registro.datos.plan)throw Error('Falta el avance libre');
    await RutaMovil.abrir();
  });
  await page.click('#rt-mapa-progreso');
  const comprobarLista=async ids=>{
    for(const campo of ['#zg-alumno','#zg-otro']){
      assert.deepEqual(await page.locator(campo+' option').evaluateAll(os=>os.map(o=>o.value)),['',...ids]);
    }
  };
  await comprobarLista(['1','2']);
  await page.selectOption('#zg-alumno','1');
  await page.waitForFunction(()=>document.querySelector('#zg-resultado').textContent.includes('1 práctica'));
  await page.selectOption('#zg-capa','frecuencia');
  await page.getByText('Progreso por zona',{exact:true}).waitFor();
  await page.getByText(/Máx. por tramo 2/).first().waitFor();
  await page.click('#zg-comparacion summary');await page.selectOption('#zg-otro','2');
  await page.getByText(/frente a Segunda · 0 %/).waitFor();
  for(const [width,height] of [[320,650],[768,980],[980,768]]){
    await page.setViewportSize({width,height});
    await page.waitForTimeout(200);
    assert.ok(await page.locator('.rt-panel').evaluate(p=>p.scrollWidth<=p.clientWidth+1));
    if(process.env.CAPTURA_RUTAS){
      await page.waitForTimeout(500);
      await page.screenshot({path:process.env.CAPTURA_RUTAS+'avance-'+width+'.png'});
    }
  }
  await require('./prueba-satelite.cjs')(page,'progreso');
  await page.selectOption('#zg-alumno','2');
  await page.getByText(/Sin recorridos GPS de este alumno/).waitFor();
  await page.evaluate(async()=>{
    const db=DatosRuta.para(cuentaActual());
    const [zona]=await EditorZonas.locales(db);
    const via=zona.datos.vias.find(v=>v.coords.length===2&&ZonasGPS.longitud(v.coords)>35&&ZonasGPS.longitud(v.coords)<60);
    window.anteriorGPS=crypto.randomUUID();
    await db.guardar('sesion',{inicio:Date.now()-86400000,fecha:'2026-12-10',profesor_id:1,
      tramos:[via.coords],zonasLocales:[],visitas:[]},2,anteriorGPS);
  });
  await page.selectOption('#zg-alumno','1');
  await page.getByText(/incluye estimaciones/).waitFor();
  await page.selectOption('#zg-alumno','2');
  await page.getByText(/1 recorrido anterior de este dispositivo/).waitFor();
  assert.ok(!(await page.textContent('#zg-resultado')).startsWith('0 %'));
  assert.deepEqual(await page.evaluate(async()=>(await DatosRuta.para(cuentaActual()).leer('registros',anteriorGPS)).datos.zonasLocales),[]);
  await page.selectOption('#zg-alumno','1');
  await page.getByText(/incluye estimaciones/).waitFor();
  console.log('HISTORIAL GPS OK · estimación local sin modificar la práctica');
  // La carga de red corrige asignaciones de la copia sin dejar la comparación anterior a la vista.
  await page.evaluate(()=>aplicarBase({alumnos:S.alumnos.map(a=>a.id===2?{...a,profesor_id:2}:a)}));
  await comprobarLista(['1']);
  assert.equal(await page.inputValue('#zg-alumno'),'1');
  assert.equal(await page.textContent('#zg-comparado'),'');
  assert.ok(await page.locator('#zg-comparacion').isHidden());
  await page.evaluate(()=>aplicarBase({alumnos:S.alumnos.map(a=>a.id===1?{...a,profesor_id:null}:a)}));
  await comprobarLista([]);
  assert.ok(await page.locator('#zg-alumno').isDisabled());
  assert.equal(await page.textContent('#zg-resultado'),'');
  // Dos perfiles de prueba con el mismo nombre verifican que manda el identificador.
  await page.evaluate(async()=>{
    S.perfil={id:2,nombre:'Docente'};S.flujo=null;
    await RutaMovil.comprobarPerfil();RutaMovil.alternar();cerrarHoja();
    S.vista='iniciar';S.iniciar={alumno_id:1};
    await RutaMovil.abrir();
  });
  await page.click('#rt-mapa-progreso');
  await comprobarLista(['2','3']);
  assert.equal(await page.inputValue('#zg-alumno'),'');
  console.log('PERFILES OK · selección, comparación, reasignación y cambio de perfil');
  console.log('MAPA DE PROGRESO OK · propuesta, edición manual, práctica libre, frecuencia y comparación');
};

// SOLO_CURSO=1 node scripts/prueba-rutas-ui.cjs. Docente y alumna ficticios, GPS simulado.
const assert=require('node:assert/strict');
module.exports=async function probarCurso(p,uid){
  await p.setViewportSize({width:402,height:874});
  const hora=new Date();hora.setHours(10,33,20,0);
  await p.clock.install({time:hora});
  await p.goto('http://localhost:8893/');
  await p.evaluate(async uid=>{
    const token='x.'+btoa(JSON.stringify({sub:uid}))+'.x';
    localStorage.setItem('km_sesion',JSON.stringify({user:{id:uid},refresh_token:'prueba',access_token:token,expires_at:Math.floor(Date.now()/1000)+3600}));
    ocultarAcceso();document.getElementById('app').hidden=false;document.getElementById('app').classList.add('on-app');
    S.perfil={id:1,nombre:'Docente'};S.profesores=[S.perfil];
    S.alumnos=[{id:1,nombre:'Lucía Fernández',permiso:'B',profesor_id:1,clases:11}];
    S.vehiculos=[{id:1,nombre:'Coche',matricula:'1234 BCD',km_actual:48236}];
    S.zonas=['Centro','A Ponte','As Lagoas','O Couto'];S.hoy=S.fecha=fechaLocal();
    Object.defineProperty(navigator,'wakeLock',{value:{request:async()=>({addEventListener(){},release:async()=>{}})}});
    window.posiciones=new Set();
    Object.defineProperty(navigator,'geolocation',{value:{
      watchPosition(f){posiciones.add(f);return f},clearWatch(f){posiciones.delete(f)}
    }});
    window.enviar=(longitude,latitude,timestamp=Date.now())=>{
      for(const f of posiciones)f({coords:{longitude,latitude,accuracy:5},timestamp});
    };
    const crear=MapaRuta.crear;
    MapaRuta.crear=(...args)=>window.vista=crear(...args);
    await RutaMovil.comprobarPerfil();RutaMovil.alternar();cerrarHoja();
  },uid);
  if(process.env.MAPA_PRUEBA){
    await p.evaluate(()=>RutaMovil.abrir());
    await p.locator('#rt-archivo').setInputFiles(process.env.MAPA_PRUEBA);
    await p.getByText('Mapa importado',{exact:true}).waitFor({timeout:40000});
    await p.click('.rt-cab button');
    await p.locator('dialog.rt').waitFor({state:'detached'});
  }
  await p.evaluate(()=>{
    empezarSinConexion({alumno_id:1,vehiculo_id:1,tipo:'circulacion',km:'48236',n_clases:1,zonas:[]},new Date(Date.now()-1100000));
    document.getElementById('toast').hidden=true;
  });
  await p.waitForFunction(()=>posiciones.size===1);
  await p.evaluate(()=>{
    const puntos=[[-7.86133,42.33273],[-7.861189,42.3332],[-7.860857,42.333215],[-7.860716,42.333242],
      [-7.860643,42.333294],[-7.860609,42.333363],[-7.860372,42.334234],[-7.860224,42.334868],
      [-7.860186,42.335602],[-7.860141,42.335758],[-7.860097,42.335835],[-7.859963,42.335733],
      [-7.859849,42.335631],[-7.859765,42.335525],[-7.859448,42.335012],[-7.859334,42.334908]];
    puntos.forEach(([x,y],i)=>enviar(x,y,Date.now()-(puntos.length-i)*6000));
  });
  const posicion='.rt-integrado .rt-pin[title="Posición"]';
  await p.waitForSelector(posicion);
  const antes=await p.textContent('#crono-t');
  await p.evaluate(()=>enviar(-7.859111,42.334774));
  await p.waitForFunction(async antes=>{
    const linea=await vista.map.getSource('real')?.getData();
    return vista.map.loaded()&&linea?.geometry.coordinates.at(-1)?.at(-1)[0]===-7.859111&&
      document.querySelector('#crono-t').textContent!==antes;
  },antes);
  await p.evaluate(()=>document.fonts.ready);
  const foto=async nombre=>{
    if(process.env.CAPTURA_RUTAS)await p.screenshot({path:process.env.CAPTURA_RUTAS+nombre+'.png'});
  };
  await foto('practica');
  await p.click('.rt-ampliar');await p.waitForTimeout(300);await foto('ampliado');
  assert.ok(await p.isVisible('#rt-centro'));
  await p.click('.rt-ampliar');
  assert.ok(await p.isHidden('#rt-centro'));
  for(const ancho of [320,390,430,768]){
    await p.setViewportSize({width:ancho,height:ancho===320?568:844});
    assert.ok(await p.evaluate(()=>['#v-curso','.rt-integrado','.rt-creditos','.marcas-cab','#barra-curso'].every(s=>{
      const el=document.querySelector(s);return el.scrollWidth<=el.clientWidth+1;
    })),String(ancho));
  }
  await p.setViewportSize({width:402,height:874});
  for(const campo of ['zonas','trabajado']){
    const panel=p.locator('#marcas-curso-'+campo);
    const boton=p.locator('.marcas-pliegue[aria-controls="marcas-curso-'+campo+'"]');
    assert.ok(await panel.isHidden());
    await boton.click();await panel.locator('.chip').first().click();
    assert.equal(await boton.locator('small').textContent(),'1 marcada');
    await boton.click();assert.ok(await panel.isHidden());
  }
  await p.click('#barra-curso .btn-pausa');
  await p.waitForFunction(()=>!posiciones.size&&document.querySelector('.rt-cab small')?.textContent==='En pausa');
  await p.click('.curso-hoy');
  await p.click('.practica-activa');
  await p.waitForSelector(posicion);
  assert.equal(await p.evaluate(()=>posiciones.size),0);
  await p.click('#barra-curso .btn-pri');
  await p.waitForFunction(()=>posiciones.size===1);
  await p.click('.curso-hoy');
  await p.waitForSelector('.rt-integrado',{state:'detached'});
  await p.click('.practica-activa');
  await p.waitForSelector(posicion);
  assert.equal(await p.evaluate(()=>posiciones.size),1);
  await p.click('#barra-curso .btn-pri');
  await p.waitForSelector('#v-kmfinal.on');
  assert.equal(await p.locator('.rt-integrado').count(),0);
  console.log('MAPA EN CURSO OK');
};

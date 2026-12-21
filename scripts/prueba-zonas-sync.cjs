// Dos orígenes (PC y móvil) y un almacén de empresa simulado. No se pasa ningún archivo.
const assert=require('node:assert/strict');
module.exports=async function probar(page,uid){
  const nube=new Map();
  let red=false;
  const real=!!process.env.ZONAS_REALES;
  await page.exposeFunction('indicePrueba',b=>require('../db/rutas').callesZona(b));
  await page.exposeFunction('intercambioPrueba',async(cuenta,op)=>{
    assert.equal(cuenta,uid);
    if(!red)return null;
    if(op.tipo==='guardar'){
      nube.set(op.clave,{clave:op.clave,valor:op.valor,updated_at:new Date().toISOString()});
      return [];
    }
    if(op.tipo==='zona')return [nube.get(op.clave)].filter(Boolean);
    return [...nube.values()].filter(r=>r.clave.startsWith(op.prefijo));
  });
  const abrirPC=async()=>{
    await page.setViewportSize({width:1150,height:730});
    await page.goto('http://localhost:8888/desktop');
    await page.evaluate(async({uid,real})=>{
      window.api={cuentaRutas:async()=>uid,getAlumnos:async()=>[{id:1,nombre:'Prueba',permiso:'B'},{id:2,nombre:'Otra'}],
        getReservas:async()=>[],getZonasPractica:async()=>[],getPracticas:async()=>[],syncZonas:intercambioPrueba,
        callesZona:real?indicePrueba:async()=>[{id:99,nombre:'Avenida',coords:[[-7.866,42.336],[-7.860,42.336]]}]};
      window.hoyISO=()=>'2026-12-17';window.esc=s=>s;window.getSucursalActual=()=>null;
      const crear=MapaRuta.crear;
      MapaRuta.crear=(...args)=>window.vista=crear(...args);
      await abrirRutas(1);
      vista.map.jumpTo({center:real?[-7.867,42.33754]:[-7.863,42.336],zoom:16});
    },{uid,real});
    await page.waitForTimeout(600);
  };
  await abrirPC();
  await page.click('#rt-zonas');await page.fill('#zg-nombre','Barrio');
  await page.click('#zg-libre');
  const box=await page.locator('.zg-libre').boundingBox();
  const x=box.x+box.width/2,y=box.y+box.height/2;
  await page.mouse.move(x-180,y-80);await page.mouse.down();
  for(const [a,b] of [[-60,-110],[10,-50],[140,-100],[180,80],[30,110],[-120,95],[-180,-80]]){
    await page.mouse.move(x+a,y+b,{steps:10});
  }
  await page.mouse.up();
  await page.waitForFunction(()=>!document.querySelector('#zg-cerrar').disabled);
  assert.ok(await page.locator('.rt-pin').count()>=5);
  await page.click('#zg-cerrar');await page.click('#zg-guardar');
  await page.getByText(/Envío al móvil pendiente/).waitFor();
  assert.equal(nube.size,0);
  red=true;
  await page.click('#rt-itinerario');await page.click('#rt-zonas');
  await page.getByText(/Sincronizada con la cuenta/).waitFor();
  assert.equal(nube.size,1);
  if(process.env.CAPTURA_RUTAS)await page.screenshot({path:process.env.CAPTURA_RUTAS+'libre.png'});
  await page.route('**/rest/v1/zonas_gps*',async r=>{
    if(!red)return r.abort();
    const req=r.request(),url=new URL(req.url()),q=url.searchParams;
    if(req.method()==='POST'){
      const {clave,valor,empresa_id,updated_at}=req.postDataJSON();
      assert.equal(empresa_id,uid);
      if(clave.startsWith('gps.z.')){
        assert.equal(req.postDataJSON().alumno_id,undefined);
        assert.deepEqual(Object.keys(valor).sort(),['entorno','nombre','tipo','version','vias']);
      }else{
        assert.equal(req.postDataJSON().alumno_id,1);
        assert.deepEqual(Object.keys(valor).sort(),['marcas','plan']);
      }
      nube.set(clave,{clave,valor,updated_at:updated_at||new Date().toISOString()});
      return r.fulfill({status:201,body:''});
    }
    assert.equal(q.get('empresa_id'),'eq.'+uid);
    const k=q.get('clave');
    return r.fulfill({json:[...nube.values()].filter(x=>k.startsWith('eq.')?x.clave===k.slice(3):x.clave.startsWith(k.slice(5,-1)))});
  });
  await page.setViewportSize({width:390,height:780});
  await page.goto('http://localhost:8889/');
  await page.evaluate(async uid=>{
    const token='x.'+btoa(JSON.stringify({sub:uid}))+'.x';
    localStorage.setItem('km_sesion',JSON.stringify({user:{id:uid},refresh_token:'prueba',access_token:token,expires_at:Math.floor(Date.now()/1000)+3600}));
    S.perfil={id:1,nombre:'Docente'};S.alumnos=[{id:1,nombre:'Prueba',permiso:'B',profesor_id:1}];
    S.vehiculos=[{id:2,nombre:'Coche',matricula:'Prueba'}];S.fecha=S.hoy=fechaLocal();
    await RutaMovil.comprobarPerfil();RutaMovil.alternar();cerrarHoja();
    document.getElementById('app').hidden=false;
    abrirIniciar({alumno_id:1,vehiculo_id:2});
  },uid);
  await page.waitForFunction(()=>document.querySelector('#rt-asignada')?.options.length===2);
  await page.selectOption('#rt-asignada',{label:'Zona GPS · Barrio'});
  assert.match(await page.textContent('#rt-resumen'),/Plano incluido/);
  red=false;
  await page.evaluate(async real=>{
    const ahora=Date.now();
    const puntos=Array.from({length:12},(_,i)=>[...(real?[-7.86593,42.3369+i*.0001]:[-7.864+i*.00012,42.336]),ahora-12000+i*1000,4]);
    window.Capacitor={isNativePlatform:()=>false,Plugins:{Gps:{iniciar:async()=>{},detener:async()=>{},leer:async()=>({puntos})}}};
    const F=S.flujo={alumno_id:1,profesor_id:1,fecha:fechaLocal(),inicio_ms:ahora};
    RutaMovil.iniciar(F,S.iniciar);
    await RutaMovil.abrir(F);
  },real);
  await page.waitForFunction(()=>/^[1-9]/.test(document.querySelector('.rt-info').innerText));
  if(process.env.CAPTURA_RUTAS){
    await page.click('.zg-ver');await page.waitForTimeout(500);
    await page.screenshot({path:process.env.CAPTURA_RUTAS+'movil-auto.png'});
  }
  const pct=parseInt(await page.textContent('.rt-info'));
  await page.click('.rt-cab button');
  await page.evaluate(async()=>{S.flujo.cerrada=true;await RutaMovil.finalizar(S.flujo,false)});
  assert.equal(nube.size,1);
  red=true;
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  for(let i=0;i<60&&nube.size<2;i++)await page.waitForTimeout(100);
  assert.equal(nube.size,2);
  // Diseño previo del móvil. Compartirlo sin volver a dibujar, incluso sin red.
  await page.evaluate(async()=>{
    const db=DatosRuta.para(cuentaActual());
    const ps=Array.from({length:120},(_,i)=>[-7.863+.0015*Math.cos(i*Math.PI/60),42.336+.001*Math.sin(i*Math.PI/60)]);
    const calles=[{id:42,nombre:'Otra calle',coords:[[-7.866,42.3355],[-7.860,42.3355]]}];
    await db.poner('meta','zonasGPSMovil',[{id:crypto.randomUUID(),sello:crypto.randomUUID(),nombre:'Desde el teléfono',
      zona:{terrenos:[{ps,calles}],extras:[],omitidas:[]}}]);
    S.flujo=null;S.iniciar=null;
    await RutaMovil.abrir();
  });
  await page.click('#rt-mapa-progreso');await page.click('#rt-zonas');
  await page.selectOption('#zg-lista',{label:'Desde el teléfono'});
  assert.equal(nube.size,2);
  red=false;
  await page.click('#zg-compartir');
  await page.waitForFunction(()=>document.querySelector('#zg-sync').textContent.includes('pendiente'));
  assert.equal(nube.size,2);
  red=true;
  await page.evaluate(()=>RutaMovil.sincronizar());
  await page.waitForFunction(()=>document.querySelector('#zg-sync').textContent.includes('Zona compartida'));
  assert.equal(nube.size,3);
  await page.click('#rt-avance');
  await page.waitForFunction(()=>document.querySelector('#zg-zona').options.length===3);
  assert.equal(await page.locator('#zg-zona option').filter({hasText:'Desde el teléfono'}).count(),1);
  await abrirPC();await page.click('#rt-avance');
  await page.waitForFunction(()=>document.querySelector('#zg-zona').options.length===3);
  await page.selectOption('#zg-zona',{label:'Desde el teléfono'});
  await page.waitForFunction(()=>document.querySelector('#zg-resultado').textContent.startsWith('0 %'));
  await page.selectOption('#zg-zona',{label:'Barrio'});
  await page.waitForFunction(n=>parseInt(document.querySelector('#zg-resultado').textContent)===n,pct);
  await page.getByText('Sincronizado',{exact:true}).waitFor();
  assert.equal(parseInt(await page.textContent('#zg-resultado')),pct);
  if(process.env.CAPTURA_RUTAS){await page.waitForTimeout(600);await page.screenshot({path:process.env.CAPTURA_RUTAS+'progreso.png'})}
  await page.selectOption('#zg-alumno','2');
  await page.waitForFunction(()=>document.querySelector('#zg-resultado')?.textContent.startsWith('0 %'));
  red=false;
  await abrirPC();await page.click('#rt-avance');
  await page.waitForFunction(()=>document.querySelector('#zg-descarga').textContent.includes('Sin actualizar'));
  assert.equal(await page.locator('#zg-zona option').count(),3);
  // Crear un contorno grande con clics en el PC y recuperar sus 128 tiradores.
  await page.click('#rt-zonas');await page.fill('#zg-nombre','Contorno grande');
  await page.evaluate(real=>{
    for(let i=0;i<128;i++){
      const a=i*Math.PI/64;
      vista.map.fire('click',{originalEvent:{target:vista.map.getCanvas()},
        lngLat:new maplibregl.LngLat((real?-7.867:-7.863)+.0015*Math.cos(a),(real?42.33754:42.336)+.001*Math.sin(a))});
    }
  },real);
  assert.equal(await page.locator('.zg-vertice').count(),128);
  await page.click('#zg-cerrar');await page.click('#zg-guardar');
  await page.selectOption('#zg-lista','');
  await page.selectOption('#zg-lista',{label:'Contorno grande'});
  await page.click('#zg-terrenos summary');
  await page.locator('#zg-terrenos .rt-row button').first().click();
  assert.equal(await page.locator('.zg-vertice').count(),128);
  console.log('MÓVIL → PC OK · envío pendiente, copia única, sin red y 128 esquinas');
  console.log('MANO ALZADA Y SINCRONIZACIÓN OK',pct+' %');
};

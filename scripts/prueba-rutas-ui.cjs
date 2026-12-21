// Playwright. Datos inventados y peticiones interceptadas. SATELITE_REAL=1 permite fotos públicas del IGN.
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--enable-unsafe-swiftshader']});
 try{
 const page=await browser.newPage({viewport:{width:1180,height:740},serviceWorkers:'block',
   ...(process.env.SOLO_CURSO?{deviceScaleFactor:2,isMobile:true,hasTouch:true}:{})});
 page.setDefaultTimeout(7000);
 const errores=[];
 page.on('pageerror',e=>{errores.push(e.message);console.error(e.stack.slice(0,600))});
 const uid='11111111-1111-4111-8111-111111111111';
 await page.route('**/*',async r=>{
   const u=new URL(r.request().url()),p=u.pathname;
   if(u.hostname==='www.ign.es')errores.push('Petición de fotos sin activar Satélite');
   if(p==='/route')return r.fulfill({json:{trip:{summary:{length:5.2,time:780},legs:[{shape:'????',maneuvers:[]}]}}});
   if(p.startsWith('/tiles/')){
     if(process.env.ZONAS_REALES&&u.origin==='http://127.0.0.1:7070'){
       try{return await r.fulfill({response:await r.fetch(),headers:{'Access-Control-Allow-Origin':'*','Content-Type':'image/png'}})}
       catch{return r.abort()}
     }
     return r.fulfill({path:'web-remote/icons/icon-192.png'});
   }
   if(u.hostname!=='localhost')return r.abort();
   if(p.startsWith('/api/'))return r.fulfill({json:{ok:true,profesores:[],alumnos:[],vehiculos:[],practicas:[],reservas:[]}});
   if(p==='/rutas/movil.js'){
     const huella=require('node:crypto').createHash('sha256').update('DOCENTE').digest('hex');
     return r.fulfill({contentType:'text/javascript',body:fs.readFileSync('web-remote/rutas/movil.js','utf8').replace(/[a-f0-9]{64}/,huella)});
   }
   if(p==='/desktop'){
    const html=fs.readFileSync('index.html','utf8');
    const scripts=html.match(/<link rel="stylesheet" href="web-remote\/rutas[\s\S]*?renderer\/rutas.js"><\/script>/)[0];
    return r.fulfill({contentType:'text/html',body:'<!DOCTYPE html><meta charset="UTF-8">'+html.match(/<meta http-equiv="Content-Security-Policy"[^>]+>/)[0]+'<link rel="stylesheet" href="/styles.css"><body>'+scripts});
   }
   const f=p==='/styles.css'||p.startsWith('/renderer/')||p.startsWith('/web-remote/')?p.slice(1):'web-remote'+(p==='/'?'/index.html':p);
   if(p==='/'){
     const politica=require('../web-remote/vercel.json').headers.flatMap(r=>r.headers).find(h=>h.key==='Content-Security-Policy');
     return r.fulfill({path:f,headers:{'Content-Security-Policy':politica.value}});
   }
   if(fs.existsSync(f)&&fs.statSync(f).isFile())return r.fulfill({path:f});
   return r.abort();
 });
 if(process.env.SOLO_CURSO){
   await require('./prueba-mapa-curso.cjs')(page,uid);assert.deepEqual(errores,[]);return;
 }
 if(process.env.SOLO_PROGRESO){
   await require('./prueba-progreso.cjs')(page,uid);assert.deepEqual(errores,[]);return;
 }
 if(process.env.SOLO_ZONAS_SYNC){
   await require('./prueba-zonas-sync.cjs')(page,uid);assert.deepEqual(errores,[]);return;
 }
 await page.goto('http://localhost/desktop');
 await page.evaluate(async uid=>{
   window.api={cuentaRutas:async()=>uid,getAlumnos:async()=>[{id:1,nombre:'Prueba',permiso:'B'}],getReservas:async()=>[{id:2,alumno_id:1,duracion_min:60}],getZonasPractica:async()=>['Centro'],getPracticas:async()=>[],syncRutas:async()=>null};
   window.hoyISO=()=>'2026-12-15';window.esc=s=>s;window.getSucursalActual=()=>null;
   const crear=MapaRuta.crear;
   MapaRuta.crear=(...args)=>window.vista=crear(...args);
   await abrirRutas(1,2);
 },uid);
 assert.equal(await page.inputValue('#rt-min'),'60');
 await page.waitForTimeout(650);
 for(const tema of ['claro','oscuro','negro']){
   await page.evaluate(t=>document.body.dataset.theme=t,tema);
   await page.waitForTimeout(400);
   const fallo=await page.evaluate(()=>{
     const d=document.querySelector('.rt'),p=d.querySelector('.rt-panel');
     const ref=document.createElement('button');ref.className='btn btn-primary';document.body.append(ref);
     const estilos=getComputedStyle(ref),btn=getComputedStyle(d.querySelector('#rt-asignar'));
     const mal=['color','backgroundColor','borderRadius','fontSize','transitionDuration'].filter(k=>estilos[k]!==btn[k]);
     ref.remove();if(p.scrollWidth>p.clientWidth)mal.push('desborde');return mal;
   });
   assert.deepEqual(fallo,[]);
   if(process.env.CAPTURA_RUTAS)await page.locator('.rt-panel').screenshot({path:process.env.CAPTURA_RUTAS+tema+'.png'});
 }
 await page.evaluate(async uid=>{
   const db=DatosRuta.para(uid);
   await MapaRuta.descargar(db,[-7.866,42.331,-7.8659,42.3311],'Zona de prueba',()=>{});
   const areas=await db.leer('meta','areas');
   if(!MapaRuta.cubierto([-7.86599,42.33105],areas)||MapaRuta.cubierto([0,0],areas))throw Error('Cobertura incorrecta');
 },uid);
 await page.click('#rt-directa');
 await page.getByText(/5.2 km/).waitFor();
 assert.match(await page.textContent('#rt-orden'),/Xinzo de Limia.*Ourense/s);
 await page.click('#rt-invertir');
 assert.match(await page.textContent('#rt-orden'),/Ourense.*Xinzo de Limia/s);
 await page.click('#rt-volver');
 assert.match(await page.textContent('#rt-orden'),/Vuelta a la salida/);
 await page.click('#rt-limpiar');
 await page.evaluate(()=>vista.map.jumpTo({center:[-7.863,42.336],zoom:13}));
 await page.locator('.rt-lienzo canvas').click({position:{x:200,y:200}});
 await page.locator('.rt-lienzo canvas').click({position:{x:350,y:300}});
 await page.getByText(/5.2 km/).waitFor();
 await page.fill('#rt-nombre','Ejercicio');
 await page.click('#rt-guardar');await page.click('#rt-asignar');
 await page.getByText(/Asignada · Ejercicio/).waitFor();
 const descarga=page.waitForEvent('download');
 await page.click('#rt-portatil');
 const fichero=await (await descarga).path();
 assert.ok(!fs.readFileSync(fichero,'utf8').includes('alumno_id'));
 await page.fill('#rt-nuevo','Entrada');await page.click('#rt-punto');
 const zonaGPS=await require('./prueba-zonas.cjs').editar(page);
 assert.equal(await page.evaluate(async()=> (await DatosRuta.para('aislada').todos()).length),0);
 await page.setViewportSize({width:390,height:780});
 await page.goto('http://localhost/');
 await page.evaluate(async uid=>{
   const token='x.'+btoa(JSON.stringify({sub:uid}))+'.x';
   localStorage.setItem('km_sesion',JSON.stringify({user:{id:uid},refresh_token:'prueba',access_token:token,expires_at:Math.floor(Date.now()/1000)+3600}));
   S.perfil={id:1,nombre:'Docente'};S.alumnos=[{id:1,nombre:'Prueba',permiso:'B'}];
   await RutaMovil.comprobarPerfil();
   const libre={};
   RutaMovil.iniciar(libre,{tipo:'circulacion'});
   if(libre.gpsId||RutaMovil.visible()||RutaMovil.controles({}))throw Error('Piloto activo por defecto');
   menuPerfil();
   const boton=document.querySelector('[aria-label="Mostrar rutas y mapas"]');
   if(boton?.getAttribute('aria-checked')!=='false')throw Error('Falta el ajuste');
   boton.click();cerrarHoja();
   if(!RutaMovil.visible())throw Error('No se activó');
   S.perfil={id:2,nombre:'Otro'};
   await RutaMovil.comprobarPerfil();
   if(RutaMovil.permitido()||RutaMovil.visible()||RutaMovil.controles({}))throw Error('Visible en otro perfil');
   S.perfil={id:1,nombre:'Docente'};
   await RutaMovil.comprobarPerfil();
   if(!RutaMovil.visible())throw Error('No persiste');
   const p=(await DatosRuta.para(uid).todos()).find(r=>r.tipo==='punto');
   const [x,y]=p.datos.coords[0];
   window.Capacitor={Plugins:{Gps:{iniciar:async()=>{},detener:async()=>{},leer:async()=>({puntos:[[x,y,Date.now()],[x+.0001,y,Date.now()+1000]]})}}};
   const F=S.flujo={alumno_id:1,inicio_ms:Date.now(),fecha:fechaLocal(),practica_ids:[12,13]};
   RutaMovil.iniciar(F,{tipo:'circulacion'});F.cerrada=true;await RutaMovil.finalizar(F);
 },uid);
 if(process.env.CAPTURA_RUTAS){await page.waitForTimeout(650);await page.locator('.rt-panel').screenshot({path:process.env.CAPTURA_RUTAS+'movil.png'})}
 await page.selectOption('#rt-revisar select','repetir');await page.click('#rt-ok');await page.locator('#rt-ok').waitFor({state:'detached'});
 await page.evaluate(async()=>{
   delete window.Capacitor;
   window.activaciones=0;window.liberada=false;
   Object.defineProperty(navigator,'wakeLock',{configurable:true,value:{request:async()=>{activaciones++;return {addEventListener(){},release:async()=>{liberada=true}}}}});
   Object.defineProperty(navigator,'geolocation',{configurable:true,value:{watchPosition:f=>{f({coords:{longitude:-7.863,latitude:42.336,accuracy:5},timestamp:Date.now()});return 23},clearWatch:i=>window.detenido=i}});
   S.flujo={alumno_id:1,fecha:fechaLocal(),inicio_ms:Date.now()};
   RutaMovil.iniciar(S.flujo,{tipo:'circulacion'});
 });
 await page.waitForFunction(()=>window.activaciones===1);
 await page.waitForFunction(async()=> (await Conduccion.gps().leer({id:S.flujo.gpsId})).puntos.length===1);
 await page.evaluate(async()=>{await RutaMovil.abrir(S.flujo);await RutaMovil.parar(S.flujo,true)});
 assert.ok(await page.evaluate(()=>liberada&&detenido===23&&!!document.querySelector('.rt-conduccion')));
 await page.click('.rt-cab button');
 await page.evaluate(()=>RutaMovil.abrir());
 await page.locator('#rt-importar').setInputFiles(fichero);
 await page.getByText('Ruta importada',{exact:true}).waitFor();
 if(process.env.MAPA_PRUEBA){
   await page.locator('#rt-archivo').setInputFiles(process.env.MAPA_PRUEBA);
   await page.waitForFunction(()=>document.querySelector('.rt-cab small')?.textContent==='Mapa importado',null,{timeout:60000});
   assert.ok(!(await page.textContent('.rt-aviso')).includes('No se pudo abrir'));
   const roto=fs.readFileSync(process.env.MAPA_PRUEBA);
   const clave=await page.evaluate(async uid=>{
     const db=DatosRuta.para(uid),a=(await db.leer('meta','areas')).at(-1);
     return MapaRuta.claves(a.b)[0];
   },uid);
   const suma=()=>page.evaluate(async({uid,clave})=>{
     const db=DatosRuta.para(uid);
     return String(new Uint8Array(await crypto.subtle.digest('SHA-256',await db.leer('mapas',clave))));
   },{uid,clave});
   const original=await suma();
   roto[4+roto.readUInt32LE(0)+55]^=1;
   await page.locator('#rt-archivo').setInputFiles({name:'roto.aulamapa',mimeType:'application/octet-stream',buffer:roto});
   await page.waitForFunction(()=>document.querySelector('.rt-aviso').textContent.includes('No se pudo abrir'));
   assert.equal(await suma(),original);
   await page.locator('#rt-importar').setInputFiles({name:'vacia.aularuta',mimeType:'application/octet-stream',buffer:Buffer.from('{}')});
   await page.waitForFunction(()=>document.querySelector('.rt-aviso').textContent.includes('No se pudo importar'));
   assert.equal(await page.locator('#rt-lista .fila').count(),2);
   if(process.env.RUTA_PRUEBA){
     await page.locator('#rt-importar').setInputFiles(process.env.RUTA_PRUEBA);
     await page.waitForFunction(()=>!document.querySelector('#rt-importar').disabled);
     assert.match(await page.textContent('.rt-info'),/Ourense centro · 4 min/);
     await page.waitForTimeout(1200);
     if(process.env.CAPTURA_RUTAS)await page.screenshot({path:process.env.CAPTURA_RUTAS+'real.png'});
     await page.locator('#rt-importar').setInputFiles(process.env.RUTA_PRUEBA);
     await page.waitForFunction(()=>!document.querySelector('#rt-importar').disabled);
     assert.equal(await page.locator('#rt-lista .fila').count(),3);
     for(const [width,height] of [[320,568],[667,375],[800,1100],[1024,768]]){
       await page.setViewportSize({width,height});
       await page.waitForTimeout(250);
       const fallo=await page.evaluate(()=>{
         const p=document.querySelector('.rt-panel'),map=document.querySelector('.rt-lienzo');
         return p.scrollWidth>p.clientWidth+1||map.clientHeight<140||map.clientWidth<220;
       });
       assert.equal(fallo,false,'Desborde a '+width);
       if(process.env.CAPTURA_RUTAS)await page.screenshot({path:process.env.CAPTURA_RUTAS+width+'.png'});
     }
     assert.equal(await page.textContent('.rt-aviso'),'');
   }
 }
 await page.click('.rt-cab button');
 const sesion=await page.evaluate(async uid=>(await DatosRuta.para(uid).todos()).find(r=>r.tipo==='sesion').datos,uid);
 assert.deepEqual(sesion.practicas,[12,13]);assert.equal(sesion.visitas.length,1);assert.equal(sesion.marcas[sesion.visitas[0]],'repetir');
 await page.evaluate(async uid=>{
   const nube=new Map();
   let caida=true,rev=0;
   const intercambio=async(cursor,filas)=>{
     if(caida)throw Error('Sin conexión');
     for(const r of filas)nube.set(r.id,{...r,revision:++rev});
     return Array.from(nube.values()).filter(r=>r.revision>cursor);
   };
   const d=DatosRuta.para(uid,intercambio);
   await d.sincronizar().catch(()=>{});
   if(!(await d.todos()).some(x=>x.pendiente))throw Error('Pérdida sin red');
   caida=false;
   await Promise.all([d.sincronizar(),d.sincronizar()]);
   if(nube.size!==4||(await d.todos()).some(x=>x.pendiente))throw Error('Error en reintento');
   const segundo=DatosRuta.para('otro-dispositivo',intercambio);
   await segundo.sincronizar();
   const r=(await segundo.todos()).find(r=>r.tipo==='sesion');
   if(!r)throw Error('Falta sesión');
   nube.set(r.id,{...r,datos:{},retirada:true,revision:++rev});
   await segundo.sincronizar();
   if((await segundo.leer('registros',r.id)).datos.tramos)throw Error('Persisten recorridos');
 },uid);
 if(process.env.RUTA_PRUEBA&&process.env.MAPA_PRUEBA){
   await page.evaluate(async uid=>{
     S.vehiculos=[{id:2,nombre:'Coche',matricula:'Prueba'}];
     S.flujo=null;S.fecha=S.hoy=fechaLocal();
     document.getElementById('app').hidden=false;
     S.alumnos.push({id:3,nombre:'Otra',permiso:'B'});
     abrirIniciar({alumno_id:1,vehiculo_id:2});
     const db=DatosRuta.para(uid);
     window.rutaPrueba=(await db.leer('meta','portatiles')).find(x=>x.datos.nombre==='Ourense centro');
     if((await db.leer('meta','areas')).length!==2)throw Error('Zonas duplicadas');
     window.emite=null;
     Object.defineProperty(navigator,'geolocation',{configurable:true,value:{watchPosition:f=>{window.emite=f;return 0},clearWatch:()=>window.emite=null}});
   },uid);
   await page.waitForFunction(()=>document.querySelector('#rt-asignada')?.options.length>=3);
   await page.selectOption('#rt-asignada',await page.evaluate(()=>rutaPrueba.id));
   await page.evaluate(()=>fijarAlumnoIniciar(3));
   await page.waitForFunction(()=>S.iniciar.plan==='');
   await page.evaluate(()=>fijarAlumnoIniciar(1));
   await page.waitForFunction(()=>document.querySelector('#rt-asignada')?.options.length>=3);
   await page.selectOption('#rt-asignada',await page.evaluate(()=>rutaPrueba.id));
   await page.evaluate(()=>{
     const pista={};RutaMovil.iniciar(pista,{tipo:'pista'});if(pista.gpsId)throw Error('GPS en pista');
     S.iniciar.km='100';empezarSinConexion(S.iniciar,new Date());
   });
   await page.waitForFunction(()=>!!window.emite);
   await page.evaluate(async()=>{
     const ahora=Date.now();
     const emitir=(x,y,t,a=5)=>emite({coords:{longitude:x,latitude:y,accuracy:a},timestamp:t});
     emitir(-7.865,42.339,ahora-4000);
     emitir(0,0,ahora-3900);emitir(-7.8651,42.339,ahora-3700,100);
     emitir(-7.8651,42.339,ahora-3000);
     emitir(-7.8651,42.339,ahora-3800);
     if((await Conduccion.gps().leer({id:S.flujo.gpsId})).puntos.length!==2)throw Error('Lecturas GPS incorrectas');
     await RutaMovil.abrir(S.flujo);
   });
   await page.getByText('GPS activo',{exact:true}).waitFor();
   await page.waitForTimeout(700);
   if(process.env.CAPTURA_RUTAS)await page.screenshot({path:process.env.CAPTURA_RUTAS+'curso.png'});
   await page.click('.rt-cab button');
   await page.evaluate(()=>pausarPractica());
   await page.waitForFunction(()=>!window.emite);
   await page.evaluate(()=>reanudarPractica());
   await page.waitForFunction(()=>!!window.emite);
   await page.evaluate(async()=>{
     emite({coords:{longitude:-7.8652,latitude:42.339,accuracy:5},timestamp:Date.now()+1000});
     const F=S.flujo;F.cerrada=true;await RutaMovil.finalizar(F);
     const db=DatosRuta.para(F.gpsCuenta);
     if((await db.recuperarGPS(F.gpsId)).length)throw Error('Datos sin simplificar tras finalizar');
     const sesion=await db.leer('registros',F.gpsId);
     if(sesion.datos.tramos.length!==2||sesion.datos.plan!==rutaPrueba.id)throw Error('La pausa o la ruta no se conservó');
   });
   await page.getByText('Guardar revisión',{exact:true}).waitFor();
   await page.click('#rt-ok');
   await page.locator('#rt-ok').waitFor({state:'detached'});
   await page.evaluate(async uid=>{
     const db=DatosRuta.para(uid),lista=await db.leer('meta','portatiles');
     const punto={nombre:'Cruce de prueba',id:crypto.randomUUID(),coords:[[-7.866148,42.338694]]};
     window.idCruce=punto.id;
     lista[0].datos.paradas.splice(1,0,punto);
     await db.poner('meta','portatiles',lista);
     S.flujo={alumno_id:1,profesor_id:1,fecha:fechaLocal(),inicio_ms:Date.now()};
     RutaMovil.iniciar(S.flujo,{tipo:'circulacion'});
   },uid);
   await page.waitForFunction(()=>!!window.emite);
   await page.evaluate(async()=>{
     const F=S.flujo;
     emite({coords:{longitude:-7.866148,latitude:42.338694,accuracy:4},timestamp:Date.now()});
     F.cerrada=true;
     await RutaMovil.finalizar(F);
   });
   const cruce=page.getByRole('combobox',{name:'Cruce de prueba'});
   assert.equal(await cruce.inputValue(),'visita');
   await cruce.selectOption('bien');
   await page.click('.rt-panel details summary');
   const tramo=page.locator('.rt-panel details input[type=checkbox]').first();
   await tramo.uncheck();assert.equal(await cruce.inputValue(),'');
   await tramo.check();assert.equal(await cruce.inputValue(),'bien');
   await page.click('#rt-ok');
   await page.locator('#rt-ok').waitFor({state:'detached'});
   assert.equal(await page.evaluate(async()=> (await DatosRuta.para(cuentaActual()).leer('registros',S.flujo.gpsId)).datos.marcas[idCruce]),'bien');
 }
 await require('./prueba-zonas.cjs').conducir(page,zonaGPS);
 await require('./prueba-zonas-sync.cjs')(page,uid);
 await require('./prueba-progreso.cjs')(page,uid);
 assert.deepEqual(errores,[]);console.log('RUTAS UI OK');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

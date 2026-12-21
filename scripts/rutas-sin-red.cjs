// Prueba la PWA real con caché, red cortada y una cuenta ficticia. Solo escucha en bucle local.
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const raiz=path.resolve('web-remote');
const tipos={'.tsv':'text/plain','.js':'text/javascript','.html':'text/html','.css':'text/css','.png':'image/png','.woff2':'font/woff2','.webmanifest':'application/manifest+json'};
let peticiones=0,interrumpir=false;
const cabeceras=JSON.parse(fs.readFileSync(path.join(raiz,'vercel.json'))).headers.flatMap(r=>r.headers).filter(h=>['Permissions-Policy','Content-Security-Policy'].includes(h.key));
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,'http://localhost');
 const p=url.pathname==='/'?'/index.html':url.pathname;
 if(p==='/rutas/calles-barrios.bin'||p==='/rutas/red-ourense.bin'||p==='/mapas/Ourense.aulamapa'||p==='/mapas/xinzo-ourense.bin'){
   res.setHeader('Content-Type','application/octet-stream');
   return res.end(fs.readFileSync(path.join(raiz,p)));
 }
 if(p==='/api/mapa'&&process.env.PROBAR_CIUDAD){
   peticiones++;
   if(interrumpir){res.writeHead(503);res.end();return}
   const {default:mapa}=await import('../web-remote/lib/movil/mapa.js');
   let body='';for await(const parte of req)body+=parte;
   req.body=JSON.parse(body);
   res.status=n=>{res.statusCode=n;return res};
   res.json=o=>res.end(JSON.stringify(o));
   return mapa(req,res);
 }
 if(!/^\/(?:rutas\/|icons\/|fonts\/)?[a-zA-Z0-9._-]+$/.test(p)||!tipos[path.extname(p)]){res.writeHead(404);res.end();return}
 const f=path.join(raiz,p);
 if(!fs.existsSync(f)){res.writeHead(404);res.end();return}
 let t=fs.readFileSync(f);
 if(p==='/rutas/movil.js')t=t.toString().replace(/[a-f0-9]{64}/,require('crypto').createHash('sha256').update('DOCENTE').digest('hex'));
 if(p==='/index.html')for(const h of cabeceras)res.setHeader(h.key,h.value);
 res.setHeader('Content-Type',tipos[path.extname(f)]+'; charset=utf-8');
 res.end(t);
});
(async()=>{
 await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
 const base='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--enable-unsafe-swiftshader']});
 try{
   const ctx=await browser.newContext({viewport:{width:800,height:1080}});
   await ctx.route('**/*',r=>r.request().url().startsWith(base+'/')?r.continue():r.abort());
   const fallos=[];
   ctx.on('page',p=>p.on('pageerror',e=>fallos.push(e.message.slice(0,120))));
   let p=await ctx.newPage();
   p.setDefaultTimeout(12000);
   p.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,170))});
   await p.goto(base);
   // El arranque normal exige HTTPS. En localhost Chrome admite el mismo worker.
   await p.evaluate(async()=>{await navigator.serviceWorker.register('/sw.js')});
   await p.waitForFunction(()=>navigator.serviceWorker.controller);
   await p.evaluate(async()=>{
     const uid='11111111-1111-4111-8111-111111111111';
     localStorage.setItem('km_sesion',JSON.stringify({user:{id:uid},refresh_token:'prueba',access_token:'x.'+btoa(JSON.stringify({sub:uid}))+'.x',expires_at:Math.floor(Date.now()/1000)+3600}));
     S.perfil={id:1,nombre:'Docente'};guardarPerfil(S.perfil);
     await RutaMovil.comprobarPerfil();
     if(!RutaMovil.permitido()||RutaMovil.visible()||typeof maplibregl!=='undefined')throw Error('El piloto no está en reposo');
     RutaMovil.alternar();cerrarHoja();await RutaMovil.abrir();
   });
   if(process.env.CORTES_PRUEBA){
     await require('./prueba-cortes.cjs')(ctx,p,base);
     assert.deepEqual(fallos,[]);
     console.log('CORTES OK');return;
   }
   if(process.env.TRAYECTO_PRUEBA){
     await require('./prueba-trayecto.cjs')(ctx,p,base);
     assert.deepEqual(fallos,[]);
     console.log('TRAYECTO OK');return;
   }
   if(process.env.OUR_DIRECTO){
     await p.setViewportSize({width:393,height:852});
     assert.ok(await p.isVisible('#rt-ciudad'));
     await p.click('#rt-ourense');
     await p.getByText('Mapa listo',{exact:true}).waitFor();
     assert.equal(await p.locator('#rt-guardados button').count(),1);
     assert.equal(await p.isVisible('#rt-ourense'),false);
     console.log('DESCARGA DIRECTA OK');
   }else if(process.env.PROBAR_CIUDAD){
     await p.setViewportSize({width:390,height:844});
     await ctx.grantPermissions(['geolocation'],{origin:base});
     await ctx.setGeolocation({longitude:-3.7038,latitude:40.4168,accuracy:4});
     await p.click('#rt-ubicar');
     await p.waitForFunction(()=>document.querySelector('#rt-guardar-ciudad').textContent.includes('mi ubicación'));
     await p.fill('#rt-ciudad','Ourense');
     await p.locator('#rt-resultados button').first().click();
     assert.equal(await p.inputValue('#rt-lado'),'10');
     await p.click('#rt-guardar-ciudad');
     await p.waitForFunction(()=>!document.querySelector('#rt-guardar-ciudad').disabled,null,{timeout:90000});
     console.log('Descarga',peticiones,await p.textContent('#rt-progreso'));
     assert.match(await p.textContent('#rt-progreso'),/disponible sin conexión/);
     await p.waitForTimeout(1200);
     if(process.env.CAPTURA_RUTAS)await p.screenshot({path:process.env.CAPTURA_RUTAS+'ciudad.png'});
     interrumpir=true;
     await p.fill('#rt-ciudad','Bilbao');
     await p.locator('#rt-resultados button').first().click();
     await p.click('#rt-guardar-ciudad');
     await p.waitForFunction(()=>document.querySelector('#rt-progreso').textContent.includes('No se completó'));
     assert.equal(await p.locator('#rt-guardados button').count(),1);
   }else{
     await p.locator('#rt-archivo').setInputFiles(process.env.MAPA_PRUEBA);
     await p.getByText('Mapa importado',{exact:true}).waitFor();
   }
   await p.locator('#rt-importar').setInputFiles(process.env.RUTA_PRUEBA);
   await p.getByText('Ruta importada',{exact:true}).waitFor();
   if(process.env.ZONA_PRUEBA){
     await p.locator('#rt-importar').setInputFiles(process.env.ZONA_PRUEBA);
     await p.getByText('Zona importada',{exact:true}).waitFor();
   }
   await p.close();
   await ctx.setOffline(true);
   p=await ctx.newPage();p.setDefaultTimeout(12000);
   await p.goto(base+'/');
   if(process.env.PROBAR_CIUDAD)await p.evaluate(()=>{
     const crear=MapaRuta.crear;
     MapaRuta.crear=(...args)=>{const v=crear(...args);window.mapaPrueba=v.map;return v};
   });
   await p.getByText('Rutas y mapas',{exact:true}).click();
   assert.ok(await p.evaluate(async()=>(await BarriosGPS.calles([-7.87,42.345,-7.86,42.35])).length>0));
   if(process.env.PROBAR_CIUDAD){
     await p.waitForFunction(()=>window.mapaPrueba?.loaded()&&mapaPrueba.queryRenderedFeatures({layers:['ciudad-vias']}).length>0);
     console.log('Calles sin conexión',await p.evaluate(()=>mapaPrueba.queryRenderedFeatures({layers:['ciudad-vias']}).length));
     if(process.env.CAPTURA_RUTAS)await p.screenshot({path:process.env.CAPTURA_RUTAS+'sinred.png'});
   }
   await p.locator('#rt-lista button').filter({hasText:'min'}).first().click();
   await p.waitForFunction(()=>document.querySelector('.rt-info')?.innerText.includes('km'));
   await p.waitForTimeout(1000);
   assert.equal(await p.textContent('.rt-aviso'),'');
   assert.equal(await p.locator('.rt-lienzo canvas').count(),1);
   console.log('PWA SIN RED',await p.textContent('.rt-info'));
   if(process.env.ZONA_PRUEBA){
     await p.locator('#rt-lista button').filter({hasText:'Zona GPS'}).click();
     await p.waitForFunction(()=>document.querySelector('.rt-info')?.innerText.includes('0 %'));
     console.log('ZONA SIN RED',await p.textContent('.rt-info'));
   }
   await p.click('.rt-cab button');
   await ctx.grantPermissions(['geolocation'],{origin:base});
   await ctx.setGeolocation({longitude:-7.866148,latitude:42.338694,accuracy:4});
   await p.evaluate(async()=>{
     const db=DatosRuta.para(cuentaActual());
     const [plan]=await db.leer('meta','portatiles');
     S.flujo={alumno_id:1,profesor_id:1,alumno_nombre:'Prueba',local:true,cid:'ensayo',inicio_ms:Date.now(),fecha:fechaLocal(),n_clases:1,zonas:[],trabajado:[],duracion_min:45,km_inicial:100};
     RutaMovil.iniciar(S.flujo,{tipo:'circulacion',plan:plan.id});
   });
   await p.waitForFunction(async()=> (await DatosRuta.para(cuentaActual()).recuperarGPS(S.flujo.gpsId)).length>0);
   await p.close();
   await ctx.setGeolocation({longitude:-7.866248,latitude:42.338694,accuracy:4});
   p=await ctx.newPage();p.setDefaultTimeout(12000);
   await p.goto(base+'/');
   await p.waitForFunction(async()=>S.flujo?.gpsId&&(await DatosRuta.para(cuentaActual()).recuperarGPS(S.flujo.gpsId)).length>=2);
   await p.evaluate(async()=>{
     const F=S.flujo;
     const db=DatosRuta.para(cuentaActual());
     F.cerrada=true;
     await Promise.all([RutaMovil.finalizar(F,false),RutaMovil.finalizar(F,false)]);
     const lista=await db.todos();
     if(lista.length!==1||!lista[0].datos.tramos.length)throw Error('Falta el recorrido tras volver a entrar');
     if((await db.recuperarGPS(F.gpsId)).length)throw Error('Falta limpieza');
     S.flujo=null;guardarFlujo();RutaMovil.alternar();cerrarHoja();
   });
   console.log('GPS recuperado y cerrado una sola vez');
   await p.reload();
   await p.waitForFunction(()=>S.vista==='hoy'&&RutaMovil.permitido());
   assert.equal(await p.evaluate(()=>RutaMovil.visible()||typeof maplibregl!=='undefined'),false);
   assert.equal(await p.getByText('Rutas y mapas',{exact:true}).count(),0);
   assert.deepEqual(fallos,[]);
   console.log('PWA OK');
 }finally{await browser.close()}
})().catch(e=>{console.error(e.stack.slice(0,400));process.exitCode=1}).finally(()=>server.close());

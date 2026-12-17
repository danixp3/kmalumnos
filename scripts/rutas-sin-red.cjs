// Prueba la PWA real con caché, red cortada y una cuenta ficticia. Solo escucha en bucle local.
const {chromium}=require('playwright');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const raiz=path.resolve('web-remote');
const tipos={'.js':'text/javascript','.html':'text/html','.css':'text/css','.png':'image/png','.woff2':'font/woff2','.webmanifest':'application/manifest+json'};
const cabeceras=JSON.parse(fs.readFileSync(path.join(raiz,'vercel.json'))).headers.flatMap(r=>r.headers).filter(h=>['Permissions-Policy','Content-Security-Policy'].includes(h.key));
const server=http.createServer((req,res)=>{
 const url=new URL(req.url,'http://localhost');
 const p=url.pathname==='/'?'/index.html':url.pathname;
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
   await p.locator('#rt-archivo').setInputFiles(process.env.MAPA_PRUEBA);
   await p.getByText('Mapa importado',{exact:true}).waitFor();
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
   await p.getByText('Rutas y mapas',{exact:true}).click();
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

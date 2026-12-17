// Prueba continua en un navegador temporal sin cuentas, red ni GPS reales.
// node scripts/resistencia-rutas.cjs [minutos] [intervalo en ms]
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {setTimeout:esperar}=require('node:timers/promises');
const minutos=Number(process.argv[2]||5), intervalo=Number(process.argv[3]||1000);
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
 try{
  const page=await browser.newPage({serviceWorkers:'block'});
  const errores=[];
  page.on('pageerror',e=>errores.push(e.message));
  await page.route('**/*',r=>r.request().url()==='http://localhost/'?r.fulfill({contentType:'text/html',body:'<!doctype html><title>Prueba</title>'}):r.abort());
  await page.goto('http://localhost/');
  await page.evaluate(()=>{
    window.S={flujo:null};window.RutaMovil={visible:()=>true};
    window.cuentaActual=()=> 'prueba-temporal';
    window.guardarFlujo=()=>{};
    window.toast=t=>{throw Error(t)};
    window.vigilancias=0;window.bloqueos=0;
    Object.defineProperty(navigator,'geolocation',{value:{
      watchPosition(fn){vigilancias++;window.muestra=fn;return 0},
      clearWatch(){vigilancias--;window.muestra=null}
    }});
    Object.defineProperty(navigator,'wakeLock',{value:{request:async()=>{
      bloqueos++;return {addEventListener(){},release:async()=>bloqueos--}
    }}});
  });
  for(const f of ['motor','datos','conduccion'])await page.addScriptTag({path:'web-remote/rutas/'+f+'.js'});
  const inicio=Date.now(),fin=inicio+minutos*60000;
  let clases=0,total=0;
  do{
    const id='practica-'+(++clases);
    await page.evaluate(async id=>{
      S.flujo={gpsId:id,cortes:[]};
      window.db=DatosRuta.para(cuentaActual());
      await Conduccion.gps().iniciar({id});await Conduccion.mantener(true);
    },id);
    const limite=Math.min(fin,Date.now()+(clases%2?45:60)*60000);
    let lecturas=0;
    do{
      const n=Math.min(60,Math.max(1,Math.floor((limite-Date.now())/intervalo)));
      const resultado=await page.evaluate(async({n,offset,intervalo,id})=>{
        for(let i=0;i<n;i++){
          const j=i+offset;
          muestra({coords:{longitude:-7.863+Math.sin(j/60)*.006,latitude:42.336+Math.cos(j/60)*.006,accuracy:4},timestamp:1700000000000+j*1000});
          await new Promise(resolve=>setTimeout(resolve,intervalo));
        }
        const gps=Conduccion.gps();
        const actual=(await gps.leer({id})).puntos;
        if(offset%600===0){
          await gps.detener();await Conduccion.mantener(false);
          if(vigilancias||bloqueos)throw Error('Recurso activo en pausa');
          await gps.iniciar({id});await Conduccion.mantener(true);
        }
        const guardado=await db.recuperarGPS(id);
        return {cantidad:actual.length,iguales:JSON.stringify(guardado)===JSON.stringify(actual),vigilancias,bloqueos};
      },{n,offset:lecturas,intervalo,id});
      lecturas+=n;total+=n;
      assert.deepEqual(resultado,{cantidad:lecturas,iguales:true,vigilancias:1,bloqueos:1});
      assert.deepEqual(errores,[]);
      console.log(new Date().toISOString(),{clases,lecturas,total});
    }while(Date.now()<limite);
    assert.equal(await page.evaluate(async id=>{
      await Conduccion.gps().detener();await Conduccion.mantener(false);
      await Conduccion.gps().leer({id,borrar:true});
      return (await db.recuperarGPS(id)).length+vigilancias+bloqueos;
    },id),0);
    await esperar(10);
  }while(Date.now()<fin);
  console.log('RESISTENCIA OK',clases,total);
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

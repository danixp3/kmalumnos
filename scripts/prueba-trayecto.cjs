// Ejecutar desde rutas-sin-red.cjs con TRAYECTO_PRUEBA=1.
// Práctica simulada en ambos sentidos con geometría pública del motor local de Windows.
const assert=require('node:assert/strict');
async function carretera(points){
  const respuesta=await fetch('http://127.0.0.1:8989/route',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({points,profile:'car',locale:'es',points_encoded:false})});
  return (await respuesta.json()).paths[0].points.coordinates;
}
module.exports=async(ctx,p,base)=>{
  const puntos=[[-7.7246,42.0635],[-7.8641,42.3367]];
  const lineas=[await carretera(puntos),await carretera([...puntos].reverse())];
  async function captura(nombre){
    await p.waitForTimeout(600);
    const desborde=await p.evaluate(()=>Array.from(document.querySelectorAll('.rt-panel,.rt-cab,.rt-tiempo,.rt-total,.rt-eje,.rt-panel button'))
      .filter(x=>x.offsetWidth&&x.scrollWidth>x.clientWidth+1).map(x=>x.className));
    assert.deepEqual(desborde,[]);
    if(process.env.CAPTURA_RUTAS)await p.screenshot({path:process.env.CAPTURA_RUTAS+nombre+'.png'});
  }
  await p.setViewportSize({width:393,height:852});
  await p.evaluate(()=>{document.documentElement.dataset.tema='oscuro';localStorage.setItem('km_tema','oscuro')});
  await captura('descargar');
  for(const ciudad of ['Xinzo de Limia','Allariz','Ourense']){
    await p.fill('#rt-ciudad',ciudad);
    await p.locator('#rt-resultados button').first().click();
    await p.click('#rt-anadir');
  }
  assert.match(await p.textContent('#rt-camino strong'),/Xinzo de Limia → Allariz → Ourense/);
  await p.click('#rt-quitar');
  assert.match(await p.textContent('#rt-camino strong'),/Xinzo de Limia → Allariz$/);
  // Interrupción en mitad de la descarga personalizada, sin consultar al proveedor.
  await p.evaluate(()=>{
    const real=window.fetch;
    window.lotes=0;
    window.fetch=(url,op)=>{
      if(url!=='/api/mapa')return real(url,op);
      if(++window.lotes>1)return Promise.resolve(new Response(null,{status:503}));
      const n=JSON.parse(op.body).claves.length;
      return Promise.resolve(new Response(new ArrayBuffer(4*n),{headers:{'X-Edicion':'prueba'}}));
    };
  });
  await p.click('#rt-combinar');
  await p.waitForFunction(()=>document.querySelector('#rt-progreso').textContent.includes('No se completó'));
  assert.equal(await p.evaluate(()=>window.lotes),2);
  assert.equal(await p.locator('#rt-guardados button').count(),0);
  await p.click('#rt-xinzo');
  await p.getByText('Mapa listo',{exact:true}).waitFor();
  assert.equal(await p.locator('#rt-guardados button').count(),1);
  await p.close();
  await ctx.setOffline(true);
  p=await ctx.newPage();p.setDefaultTimeout(12000);
  p.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,200))});
  await p.setViewportSize({width:393,height:852});
  await p.goto(base+'/');
  await p.evaluate(()=>{
    const crear=MapaRuta.crear;
    MapaRuta.crear=(...args)=>{const v=crear(...args);window.mapaPrueba=v.map;return v};
  });
  await p.getByText('Rutas y mapas',{exact:true}).click();
  await p.waitForFunction(()=>window.mapaPrueba?.loaded()&&mapaPrueba.queryRenderedFeatures({layers:['ciudad-avenidas']}).length);
  await captura('mapa');
  for(const centro of [...puntos,lineas[0][200]]){
    await p.evaluate(center=>mapaPrueba.jumpTo({center,zoom:15}),centro);
    await p.waitForFunction(()=>mapaPrueba.loaded()&&mapaPrueba.queryRenderedFeatures({layers:['ciudad-vias']}).length);
    assert.equal(await p.textContent('.rt-aviso'),'');
    if(centro===puntos[1])await captura('ourense');
    console.log(centro,await p.evaluate(()=>mapaPrueba.queryRenderedFeatures({layers:['ciudad-vias']}).length),'vías');
  }
  await p.click('.rt-cab button');
  await p.evaluate(async lineas=>{
    S.alumnos=[{id:1,nombre:'Prueba',permiso:'B'}];
    Object.defineProperty(navigator,'wakeLock',{configurable:true,value:{request:async()=>({addEventListener(){},release:async()=>{}})}});
    const I=S.iniciar={alumno_id:1,n_clases:2,tipo:'circulacion'};
    document.body.insertAdjacentHTML('beforeend',RutaMovil.controles(I));
    await RutaMovil.preparar(I,false);
    if(I.trayecto?.id!=='xinzo-ourense')throw Error('Falta el trayecto');
    const clasificar=await Trayectos.motor(DatosRuta.para(cuentaActual()),I.trayecto);
    const puntos=[],cortes=[];
    let tiempo=0;
    for(const l of lineas){
      if(puntos.length){tiempo+=10000;cortes.push(tiempo)}
      for(let i=1;i<l.length;i++){
        const a=l[i-1],b=l[i],m=MotorRuta.dist(a,b),n=Math.ceil(m/22);
        for(let j=0;j<n;j++){
          const p=[a[0]+(b[0]-a[0])*j/n,a[1]+(b[1]-a[1])*j/n];
          const velocidad={autovia:25,nacional:16,enlace:13}[clasificar(p)]||9;
          tiempo+=Math.round(1000*m/n/velocidad);
          puntos.push([...p,tiempo,5]);
        }
      }
    }
    const inicio=Date.now()-tiempo;
    for(const p of puntos)p[2]+=inicio;
    const id=crypto.randomUUID();
    const zona={version:1,tipo:'zonaGPS',nombre:'Salida de Xinzo',vias:[{nombre:'Salida',coords:puntos.slice(0,12).map(p=>p.slice(0,2))}]};
    await DatosRuta.para(cuentaActual()).poner('meta','portatiles',[{id,portatil:true,tipo:'zonaGPS',datos:zona,updated_at:new Date().toISOString()}]);
    const hasta=puntos.findIndex(p=>MotorRuta.dist(p,[-7.805617,42.20697])<25);
    const muestra=puntos.slice(0,hasta+1);
    const desfase=Date.now()-muestra.at(-1)[2];
    window.lecturasPrueba=muestra.map(([x,y,t,a])=>[x,y,t+desfase,a]);
    window.Capacitor={Plugins:{Gps:{iniciar:async()=>{},detener:async()=>{},leer:async()=>({puntos:window.lecturasPrueba})}}};
    window.recorridoPrueba=puntos;
    const F=S.flujo={alumno_id:1,profesor_id:1,inicio_ms:inicio,fecha:fechaLocal(),practica_ids:[12],km_inicial:100};
    RutaMovil.iniciar(F,I);F.cortes=cortes.map(t=>t+inicio);
    await RutaMovil.abrir(F);
  },lineas);
  await p.waitForFunction(()=>document.querySelector('#rt-sig')?.textContent.includes('A-52'));
  await captura('autovia');
  await p.click('.rt-cab button');
  await p.evaluate(async()=>{
    const F=S.flujo;
    window.lecturasPrueba=window.recorridoPrueba;F.cerrada=true;
    await RutaMovil.finalizar(F);
    if(F.km_inicial!==100||F.practica_ids.length!==1)throw Error('Clase alterada');
  });
  await p.waitForSelector('.rt-balance');
  console.log(await p.innerText('.rt-balance'));
  assert.match(await p.innerText('.rt-balance'),/2 incorporaciones · 2 salidas/);
  assert.match(await p.innerText('.rt-balance'),/Ida y vuelta/);
  assert.match(await p.innerText('.rt-balance'),/Salida de Xinzo/);
  await captura('resumen');
  await p.evaluate(()=>document.documentElement.dataset.tema='negro');
  await captura('resumen-negro');
  await p.evaluate(()=>delete document.documentElement.dataset.tema);
  await captura('resumen-claro');
  for(const [width,height] of [[320,568],[844,390],[412,900]]){
    await p.setViewportSize({width,height});
    await captura('ancho'+width);
  }
  await p.locator('details summary').filter({hasText:'Corregir trazado'}).click();
  await p.locator('.rt-panel details input[type=checkbox]').last().uncheck();
  assert.match(await p.innerText('.rt-balance'),/1 incorporación · 1 salida/);
  await p.click('#rt-ok');await p.locator('#rt-ok').waitFor({state:'detached'});
  assert.deepEqual(await p.evaluate(async()=>{
    const filas=(await DatosRuta.para(cuentaActual()).todos()).filter(f=>f.tipo==='sesion');
    return [filas.length,filas[0].datos.desglose.length,filas[0].datos.tramos.length];
  }),[1,1,1]);
  await p.evaluate(async()=>{
    const I=S.iniciar;
    await RutaMovil.preparar(I,false);
    if(!document.getElementById('rt-acumulado').textContent.includes('36 min'))throw Error('Acumulado no actualizado');
    I.alumno_id=2;
    await RutaMovil.preparar(I,false);
    if(document.getElementById('rt-acumulado').textContent.includes('36 min'))throw Error('El acumulado pertenece a otro alumno');
  });
};

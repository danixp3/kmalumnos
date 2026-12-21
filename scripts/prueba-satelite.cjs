// Con SATELITE_REAL=1 se comprueban las teselas de Ourense en el servicio público.
const assert=require('node:assert/strict');
module.exports=async function probar(page,tipo){
  const ruta=url=>url.origin==='https://www.ign.es'&&url.pathname==='/wmts/pnoa-ma';
  const peticiones=[];
  const foto=await page.evaluate(()=>{
    const c=document.createElement('canvas');c.width=c.height=256;
    return c.toDataURL('image/jpeg').split(',')[1];
  });
  let fallo=false;
  await page.route(ruta,r=>{
    peticiones.push(r.request());
    if(!fallo&&process.env.SATELITE_REAL)return r.continue();
    return r.fulfill({status:fallo?503:200,body:Buffer.from(foto,'base64'),headers:{'Content-Type':'image/jpeg','Access-Control-Allow-Origin':'*'}});
  });
  const plano=page.locator('.rt-fondo button').first(),fotos=page.locator('.rt-fondo button').last();
  const posicion=()=>page.evaluate(()=>[vista.map.getCenter().toArray(),vista.map.getZoom()]);
  const inicial=await posicion();
  assert.equal(await plano.getAttribute('aria-pressed'),'true');
  assert.equal(await page.evaluate(()=>vista.map.getLayoutProperty('satelite','visibility')),'none');
  await Promise.all([page.waitForRequest(r=>ruta(new URL(r.url()))),fotos.click()]);
  await page.waitForFunction(()=>vista.map.getLayoutProperty('satelite','visibility')==='visible'&&vista.map.isSourceLoaded('satelite')&&vista.map.areTilesLoaded(),null,{timeout:20000});
  assert.ok(peticiones.length);
  for(const p of peticiones){
    assert.equal(p.headers().referer,undefined);
    assert.equal(p.headers().authorization,undefined);
    assert.match(p.url(),/TILEMATRIX=\d+&TILEROW=\d+&TILECOL=\d+$/);
  }
  assert.match(await page.textContent('.rt-creditos'),/IGN/);
  assert.deepEqual(await posicion(),inicial);
  if(tipo==='progreso'){
    const areas=()=>page.evaluate(()=>vista.map.getSource('zg-perimetros').serialize().data.features.map(f=>f.properties.color));
    assert.equal(new Set(await areas()).size,2);
    const bordes=page.locator('#zg-bordes input');
    await bordes.uncheck();assert.deepEqual(await areas(),[]);
    await bordes.check();
  }
  if(process.env.CAPTURA_RUTAS){
    await page.waitForTimeout(600);
    await page.screenshot({path:process.env.CAPTURA_RUTAS+'satelite-'+tipo+'.png'});
  }
  await plano.click();assert.deepEqual(await posicion(),inicial);
  await page.context().setOffline(true);
  await fotos.click();
  assert.match(await page.textContent('.rt-fondo span'),/internet/);
  await page.context().setOffline(false);
  await fotos.click();
  await page.context().setOffline(true);
  await page.getByText('No se pudieron cargar las fotos.',{exact:false}).waitFor();
  await page.context().setOffline(false);
  fallo=true;
  await page.evaluate(()=>vista.map.jumpTo({zoom:vista.map.getZoom()+1}));
  await fotos.click();
  await page.getByText('No se pudieron cargar las fotos.',{exact:false}).waitFor();
  assert.equal(await plano.getAttribute('aria-pressed'),'true');
  fallo=false;
  await fotos.click();
  await page.waitForFunction(()=>vista.map.getLayoutProperty('satelite','visibility')==='visible'&&vista.map.isSourceLoaded('satelite')&&vista.map.areTilesLoaded(),null,{timeout:20000});
  await plano.click();
  await page.evaluate(([center,zoom])=>vista.map.jumpTo({center,zoom}),inicial);
  await page.unroute(ruta);
  console.log('SATÉLITE OK · '+tipo+' · encuadre, créditos, sin red y error del proveedor');
};

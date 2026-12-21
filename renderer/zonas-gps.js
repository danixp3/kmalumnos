// En Windows se publican las zonas propias y se conservan las recibidas sin red.
if(typeof module!=='undefined')module.exports=require('../web-remote/rutas/editor-zonas');
if(typeof window!=='undefined'&&window.api?.syncZonas){
  const enviarZonas=async()=>{
    const uid=await window.api.cuentaRutas();
    if(!uid||uid==='local')return;
    const db=DatosRuta.para(uid);
    await SyncZonas.publicar(db,EditorZonas.reunir).catch(()=>{});
    if(await SyncZonas.catalogo(db,SyncZonas.enviar)&&uid===await window.api.cuentaRutas()){
      document.querySelector('dialog.rt[open]')?.dispatchEvent(new Event('zonas-gps'));
    }
  };
  const reintentar=()=>enviarZonas().catch(()=>{});
  window.addEventListener('online',reintentar);
  setInterval(reintentar,60000);
  setTimeout(reintentar,5000);
}

// El editor se comparte con la web. El reintento de publicación es exclusivo del PC.
if(typeof module!=='undefined')module.exports=require('../web-remote/rutas/editor-zonas');
if(typeof window!=='undefined'&&window.api?.syncZonas){
  const enviarZonas=async()=>{
    const uid=await window.api.cuentaRutas();
    if(uid&&uid!=='local')await SyncZonas.publicar(DatosRuta.para(uid),EditorZonas.reunir);
  };
  const reintentar=()=>enviarZonas().catch(()=>{});
  window.addEventListener('online',reintentar);
  setInterval(reintentar,60000);
  setTimeout(reintentar,5000);
}

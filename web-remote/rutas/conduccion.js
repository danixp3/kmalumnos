// En navegador el GPS solo es fiable mientras la página esté visible.
const Conduccion = (() => {
  let registro=null, pantalla=null, encendida=false, seguimiento=null;
  const nativo=()=>window.Capacitor?.Plugins?.Gps;
  const guardar=(r)=>r.db.poner('meta','gps:'+r.id,r.puntos);
  const navegador={
    async iniciar({id}){
      if(!navigator.geolocation)throw Error('GPS no disponible');
      navegador.detener();
      const db=DatosRuta.para(cuentaActual());
      const r={id,db,puntos:await db.leer('meta','gps:'+id)||[]};
      if(S.flujo?.gpsId!==id||S.flujo.pausada_ms||S.flujo.cerrada)return;
      registro=r;
      r.watch=navigator.geolocation.watchPosition(pos=>{
        if(registro!==r||pos.coords.accuracy>40)return;
        const p=[pos.coords.longitude,pos.coords.latitude,pos.timestamp];
        if(r.puntos.length&&MotorRuta.dist(r.puntos.at(-1),p)<4)return;
        r.puntos.push(p);
        guardar(r).catch(()=>toast('No queda espacio para guardar el recorrido'));
      },()=>{if(registro===r)toast('GPS sin señal o sin permiso. Puedes seguir la clase.',4500)},
      {enableHighAccuracy:true,maximumAge:0,timeout:20000});
    },
    detener(){
      if(registro)navigator.geolocation.clearWatch(registro.watch);
      registro=null;
    },
    async leer({id,borrar}){
      const db=DatosRuta.para(cuentaActual()),clave='gps:'+id;
      if(borrar){await db.poner('meta',clave,[]);return {puntos:[]}}
      return {puntos:registro?.id===id?registro.puntos:await db.leer('meta',clave)||[]};
    }
  };
  function estado(){
    const b=document.getElementById('rt-pantalla');
    if(b)b.textContent=pantalla?'Pantalla activa':encendida?'Reintentar mantener encendida':'Mantener encendida';
  }
  async function mantener(valor){
    encendida=valor;
    if(!valor){
      const anterior=pantalla;pantalla=null;estado();
      if(anterior)await anterior.release().catch(()=>{});
      return;
    }
    if(document.hidden||pantalla||seguimiento)return;
    try{
      seguimiento=navigator.wakeLock.request('screen');
      const lock=await seguimiento;
      if(!encendida||document.hidden){await lock.release();return}
      pantalla=lock;
      lock.addEventListener('release',()=>{if(pantalla===lock)pantalla=null;estado()});
    }catch{toast('El dispositivo no permite mantener la pantalla encendida. Revisa el ahorro de batería.',4500)}
    finally{seguimiento=null;estado()}
  }
  document.addEventListener('visibilitychange',()=>{
    if(!encendida)return;
    if(document.hidden&&!nativo()&&S.flujo?.cortes){S.flujo.cortes.push(Date.now());guardarFlujo()}
    if(!document.hidden){mantener(true);if(!nativo())toast('Comprueba el recorrido. Con la pantalla oculta puede faltar algún tramo.')}
  });
  return {gps:()=>nativo()||navegador,mantener,estado,alternar:()=>mantener(!pantalla)};
})();

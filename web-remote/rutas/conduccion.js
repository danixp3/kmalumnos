// En navegador el GPS solo es fiable mientras la página esté visible.
const Conduccion = (() => {
  let registro=null, pantalla=null, encendida=false, seguimiento=null;
  const nativo=()=>window.Capacitor?.Plugins?.Gps;
  let generacion=0,ultimo=null,avisoGps='';
  // Solo reescribir el último bloque. Agrupar lecturas si el almacenamiento va lento.
  function guardar(r){
    if(r.escritura)return r.escritura;
    r.escritura=(async()=>{
      try{
        while(r.guardados<r.puntos.length){
          const n=r.puntos.length;
          await r.db.guardarGPS(r.id,r.puntos,r.base+64*Math.floor((r.guardados-r.base)/64));
          r.guardados=n;
        }
      }catch{
        if(!r.aviso)toast('No queda espacio para guardar el recorrido. Mantén abierta la práctica.');
        r.aviso=true;
      }finally{r.escritura=null}
    })();
    return r.escritura;
  }
  const navegador={
    async iniciar({id}){
      avisoGps='';
      if(!navigator.geolocation){avisoGps='GPS no disponible';throw Error(avisoGps)}
      const detener=navegador.detener(),turno=generacion;
      await detener;
      const db=DatosRuta.para(cuentaActual());
      const previa=ultimo?.id===id&&ultimo.db.cuenta===db.cuenta?ultimo:null;
      const puntos=previa?.puntos||await db.recuperarGPS(id);
      const r={id,db,puntos,base:previa?.base??puntos.length,guardados:previa?.guardados??puntos.length};
      if(turno!==generacion||!RutaMovil.visible()||S.flujo?.gpsId!==id||S.flujo.pausada_ms||S.flujo.cerrada||S.flujo.cancelada)return;
      ultimo=r;
      registro=r;
      r.watch=navigator.geolocation.watchPosition(pos=>{
        if(registro!==r)return;
        if(!RutaMovil.visible()||S.flujo?.gpsId!==id||S.flujo.cerrada||S.flujo.cancelada||S.flujo.pausada_ms){
          navegador.detener();mantener(false);return;
        }
        if(!Number.isFinite(pos.coords.accuracy)||pos.coords.accuracy>40){avisoGps='Señal imprecisa';return}
        avisoGps='';
        const p=[pos.coords.longitude,pos.coords.latitude,pos.timestamp,pos.coords.accuracy];
        const ant=r.puntos.at(-1);
        if(!p.every(Number.isFinite)||Math.abs(p[0])>180||Math.abs(p[1])>90||ant&&p[2]<=ant[2])return;
        if(ant){
          const metros=MotorRuta.dist(ant,p),ms=p[2]-ant[2];
          if(metros>40+ms*0.055)return;
          if(metros<4&&ms<15000)return;
        }
        r.puntos.push(p);
        guardar(r);
      },error=>{
        if(registro!==r)return;
        const texto=error.code===1?'Ubicación no permitida':'Buscando señal GPS';
        if(avisoGps!==texto)toast(texto+'. Puedes seguir la clase.',4500);
        avisoGps=texto;
      },
      {enableHighAccuracy:true,maximumAge:0,timeout:20000});
    },
    async detener(){
      generacion++;const r=registro;
      if(registro?.watch!=null)navigator.geolocation.clearWatch(registro.watch);
      registro=null;
      if(r)await guardar(r);
    },
    async leer({id,borrar}){
      const db=DatosRuta.para(cuentaActual());
      const r=ultimo?.id===id&&ultimo.db.cuenta===db.cuenta?ultimo:null;
      if(borrar){
        await r?.escritura;
        await db.limpiarGPS(id);
        if(r===ultimo)ultimo=null;
        return {puntos:[]};
      }
      return {puntos:r?r.puntos:await db.recuperarGPS(id)};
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
    if(!encendida&&!registro)return;
    if(document.hidden&&!nativo()&&S.flujo?.cortes&&!S.flujo.pausada_ms&&!S.flujo.cerrada){
      const t=Date.now();
      S.flujo.cortes.push(t);
      (S.flujo.ocultaciones??=[]).push(t);
      guardarFlujo();
    }
    if(!document.hidden){if(encendida)mantener(true);if(!nativo())toast('Comprueba el recorrido. Con la pantalla oculta puede faltar algún tramo.')}
  });
  return {aviso:()=>avisoGps,gps:()=>nativo()||navegador,mantener,estado,alternar:()=>mantener(!pantalla)};
})();

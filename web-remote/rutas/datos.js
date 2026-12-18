const DatosRuta = (() => {
  const bases=new Map(), sincronizando=new Map();
  function abrir(cuenta){
    if(!cuenta)throw Error('Selecciona una cuenta');
    if(!bases.has(cuenta))bases.set(cuenta,new Promise((ok,fallo)=>{
      const req=indexedDB.open('aula-rutas-'+cuenta,1);
      req.onupgradeneeded=()=>{for(const t of ['registros','mapas','meta'])req.result.createObjectStore(t)};
      req.onsuccess=()=>{
        const db=req.result;
        db.onversionchange=()=>{db.close();bases.delete(cuenta)};
        db.onclose=()=>bases.delete(cuenta);
        ok(db);
      };
      req.onerror=()=>{bases.delete(cuenta);fallo(req.error)};
    }));
    return bases.get(cuenta);
  }
  async function operar(cuenta,tabla,accion,modo='readwrite'){
    const base=await abrir(cuenta);
    return new Promise((ok,fallo)=>{
      const tx=base.transaction(tabla,modo), req=accion(tx.objectStore(tabla));
      tx.oncomplete=()=>ok(req?.result);tx.onabort=()=>fallo(tx.error);
    });
  }
  function para(cuenta,intercambio){
    const op=(tabla,accion,modo)=>operar(cuenta,tabla,accion,modo);
    const todos=()=>op('registros',t=>t.getAll(),'readonly');
    const leer=(tabla,id)=>op(tabla,t=>t.get(id),'readonly');
    // La primera versión del piloto guardaba un único array por sesión.
    const clavesGPS=id=>IDBKeyRange.bound('gps:'+id,'gps:'+id+':\uffff');
    const recuperarGPS=async id=>(await op('meta',t=>t.getAll(clavesGPS(id)),'readonly')).flat();
    const limpiarGPS=id=>op('meta',t=>{t.delete(clavesGPS(id))});
    const guardarGPS=(id,puntos,inicio)=>{
      const fin=puntos.length;
      return op('meta',t=>{
        for(let i=inicio;i<fin;i+=64){
          const k='gps:'+id+':'+String(i).padStart(10,'0');
          t.put(puntos.slice(i,Math.min(fin,i+64)),k);
        }
      });
    };
    const guardarMapa=(pares,area)=>abrir(cuenta).then(base=>new Promise((ok,fallo)=>{
      const tx=base.transaction(['mapas','meta'],'readwrite');
      tx.oncomplete=()=>ok();tx.onabort=()=>fallo(tx.error);
      try{
        const tabla=tx.objectStore('mapas');
        for(const [k,data] of pares)tabla.put(data,k);
        const meta=tx.objectStore('meta'),consulta=meta.get('areas');
        consulta.onsuccess=()=>{
          const otras=(consulta.result||[]).filter(a=>area.trayecto?a.trayecto?.id!==area.trayecto.id:
            a.trayecto||!!a.vector!==!!area.vector||!a.b.every((x,i)=>x===area.b[i]));
          meta.put([...otras,area],'areas');
        };
      }catch(e){tx.abort();fallo(e)}
    }));
    const poner=(tabla,id,v)=>op(tabla,t=>t.put(v,id));
    async function guardar(tipo,datos,alumno_id=null,id=crypto.randomUUID()){
      const fila={id,tipo,datos,alumno_id,updated_at:new Date().toISOString(),deleted:false,pendiente:true};
      await poner('registros',id,fila);
      return fila;
    }
    async function aplicarPlazos(alumnos,hoy){
      const plazos=await leer('meta','plazos')||{};
      const fichas=new Map(alumnos.map(a=>[a.id,a]));
      const bajas=[];
      for(const a of alumnos){
        const vence=MotorRuta.vence(a,plazos[a.id],hoy);
        if(vence)plazos[a.id]=vence;
        else delete plazos[a.id];
        if(a.anonimizado_en||a.nombre?.startsWith('Alumno anonimizado')||vence&&vence<=hoy)bajas.push(a.id);
      }
      await poner('meta','plazos',plazos);
      if(typeof SyncZonas!=='undefined'&&bajas.length){
        const db={cuenta,leer,poner};
        const vistas=new Set(await op('meta',t=>t.getAllKeys(IDBKeyRange.bound('gps.p.','gps.p.\uffff')),'readonly'));
        for(const id of bajas){
          const raiz=await SyncZonas.prefijo(db,id);
          if(!vistas.has(raiz))continue;
          await poner('meta',raiz,[]);
          if(window.api?.syncZonas&&cuenta!=='local')SyncZonas.retirar(db,id).catch(()=>{});
        }
      }
      for(const r of await todos()){
        const a=fichas.get(r.alumno_id);
        if(!a||r.deleted)continue;
        if(a.anonimizado_en||a.nombre?.startsWith('Alumno anonimizado')){
          await poner('registros',r.id,{...r,datos:{},deleted:true,pendiente:false});
        }else if(!r.retirada&&plazos[a.id]&&plazos[a.id]<=hoy){
          const m=Object.values(r.datos.marcas||{});
          const resumen={bien:m.filter(x=>x==='bien').length,repetir:m.filter(x=>x==='repetir').length};
          await poner('registros',r.id,{...r,retirada:true,pendiente:false,datos:{fecha:r.datos.fecha,resumen}});
        }
      }
    }
    async function completarCalles(){
      const pendientes=(await todos()).filter(r=>r.tipo==='sesion'&&!r.retirada&&!r.deleted&&r.datos.faltanCalles).slice(0,5);
      for(const r of pendientes){
        let calles;
        try{calles=await MapaRuta.calles(r.datos.tramos)}catch{continue}
        const actual=await leer('registros',r.id);
        if(!actual?.datos.faltanCalles||actual.deleted||actual.retirada||actual.updated_at!==r.updated_at)continue;
        await guardar('sesion',{...actual.datos,calles,faltanCalles:false},r.alumno_id,r.id);
      }
    }
    function sincronizar(){
      if(!sincronizando.has(cuenta))sincronizando.set(cuenta,intercambiar().finally(()=>sincronizando.delete(cuenta)));
      return sincronizando.get(cuenta);
    }
    async function intercambiar(){
      if(!intercambio)return false;
      const cambios=(await todos()).filter(x=>x.pendiente);
      let cursor=(await leer('meta','cursor'))||0;
      do{
        const lote=cambios.splice(0,10);
        const filas=await intercambio(cursor,lote.map(({pendiente,...r})=>r));
        if(!filas)return false;
        for(const fila of filas){
          await op('registros',t=>{
            const q=t.get(fila.id);
            q.onsuccess=()=>{
              const local=q.result;
              if(local?.deleted||local?.retirada&&!fila.deleted)return;
              if(!local?.pendiente||fila.deleted||fila.retirada||Date.parse(local.updated_at)<=Date.parse(fila.updated_at))t.put(fila,fila.id);
            };
          });
          cursor=Math.max(cursor,fila.revision);
        }
        await poner('meta','cursor',cursor);
        if(filas.length<100&&!cambios.length)return true;
      }while(true);
    }
    return {cuenta,guardarMapa,recuperarGPS,limpiarGPS,guardarGPS,guardar,leer,poner,todos,sincronizar,completarCalles,aplicarPlazos};
  }
  return {para};
})();

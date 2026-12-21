// Canal del piloto por cuenta. Solo geometría pública y controles superados por sesión.
// El identificador de versión cambia si cambia el orden o la forma de las calles.
const SyncZonas=(()=>{
  const hash=async texto=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(texto))),b=>b.toString(16).padStart(2,'0')).join('');
  const prefijo=async(db,id)=>'gps.p.'+await hash(db.cuenta+':alumno:'+id)+'.';
  const version=(id,z)=>hash(id+JSON.stringify(z.vias.map(c=>c.coords)));
  const uuid=s=>typeof s==='string'&&/^[a-f0-9-]{36}$/.test(s);
  const digest=s=>typeof s==='string'&&/^[0-9a-f]{64}$/.test(s);
  const vigentes=async db=>(await db.leer('meta','catalogoGPS')||[]);
  // Las copias anteriores con el mismo trazado conservan su avance al llegar la zona del PC.
  function equivalencias(catalogo,copias){
    const ids=new Map();
    for(const c of copias){
      if(c.tipo!=='zonaGPS')continue;
      const z=catalogo.find(z=>!z.archivada&&z.datos.nombre===c.datos.nombre&&
        JSON.stringify(z.datos.vias)===JSON.stringify(c.datos.vias));
      if(z)ids.set(c.id,z.id);
    }
    return ids;
  }
  const pc=(db,op)=>window.api.syncZonas(db.cuenta,op);
  async function enviar(db,op){
    const resultado=await pc(db,op);
    if(!resultado)throw Error('Cuenta sin conexión');
    return resultado;
  }
  // No reescribir los diseños del editor al confirmar una subida: pueden haberse editado.
  const enviando=new Map();
  function publicar(db,reunir,desdeMovil=false){
    if((!desdeMovil&&!window.api?.syncZonas)||db.cuenta==='local')return Promise.resolve(false);
    if(enviando.has(db.cuenta))return enviando.get(db.cuenta).catch(()=>{}).then(()=>publicar(db,reunir,desdeMovil));
    const tarea=(async()=>{
      const zonas=await db.leer('meta',desdeMovil?'zonasGPSMovil':'zonasGPS')||[];
      let fallo;
      for(const z of zonas){
        const clave='gps.z.'+z.id;
        const sello=z.sello||'inicial';
        // En el teléfono solo se sube la versión que se ha pedido compartir.
        if(desdeMovil&&await db.leer('meta','compartirGPS:'+z.id)!==sello)continue;
        if(await db.leer('meta',clave)===sello)continue;
        try{
          const vias=reunir(z.zona);
          const zona=ZonasGPS.validar({tipo:'zonaGPS',version:1,nombre:z.nombre,vias});
          // Un plano de referencia alrededor de cada terreno, sin descargar el mapa en el móvil.
          const entorno=new Map();
          const cuadros=[...z.zona.terrenos.map(t=>t.ps),...z.zona.extras.map(t=>t.coords)];
          for(const ps of cuadros.slice(0,40)){
            const x=ps.map(p=>p[0]),y=ps.map(p=>p[1]);
            const b=[Math.min(...x)-.003,Math.min(...y)-.002,Math.max(...x)+.003,Math.max(...y)+.002];
            try{
              for(const c of await (desdeMovil?BarriosGPS.calles(b):window.api.callesZona(b))){
                if(entorno.size>=2500)break;
                if(!entorno.has(c.id))entorno.set(c.id,MotorRuta.simplificar(c.coords,3));
              }
            }catch{/* La geometría guardada sigue sirviendo sin el índice local. */}
          }
          const valor={...zona,entorno:[...entorno.values()]};
          if(JSON.stringify(valor).length>3400000)valor.entorno=[];
          await (desdeMovil?movil:enviar)(db,{tipo:'guardar',clave,valor});
          await db.poner('meta',clave,sello);
        }catch(e){fallo=e}
      }
      if(fallo)throw fallo;
      return true;
    })().finally(()=>enviando.delete(db.cuenta));
    enviando.set(db.cuenta,tarea);return tarea;
  }
  async function movil(db,op){
    if(!hayRed()||cuentaActual()!==db.cuenta||!RutaMovil.visible())throw Error('Sin conexión');
    const token=await tokenAcceso();
    if(uidDeToken(token)!==db.cuenta||cuentaActual()!==db.cuenta)throw Error('Cuenta cambiada');
    const headers={apikey:SUPABASE_ANON_KEY,Authorization:'Bearer '+token,'Content-Type':'application/json'};
    const url=new URL(SUPABASE_URL+'/rest/v1/zonas_gps');
    const opts={headers,signal:AbortSignal.timeout(15000),cache:'no-store'};
    if(op.tipo==='guardar'){
      url.searchParams.set('on_conflict','empresa_id,clave');
      headers.Prefer='resolution=merge-duplicates,return=minimal';
      opts.method='POST';
      opts.body=JSON.stringify({empresa_id:db.cuenta,alumno_id:op.alumno_id,clave:op.clave,valor:op.valor});
    }else{
      url.searchParams.set('empresa_id','eq.'+db.cuenta);
      url.searchParams.set('select',op.tipo==='indice'?'clave,updated_at':'clave,valor,updated_at');
      url.searchParams.set('clave',op.clave?'eq.'+op.clave:'like.'+op.prefijo+'*');
      url.searchParams.set('order','clave.asc');
      url.searchParams.set('offset',String(op.desde||0));url.searchParams.set('limit','50');
    }
    const r=await fetch(url,opts);
    if(!r.ok||cuentaActual()!==db.cuenta)throw Error(r.status===403?'Sin permiso para compartir zonas':'Intercambio pendiente');
    return opts.method?[]:r.json();
  }
  async function paginas(db,peticion,tipo,prefijo){
    const resultado=[];
    for(;;){
      const filas=await peticion(db,{tipo,prefijo,desde:resultado.length});
      if(!Array.isArray(filas))throw Error('No se pudo leer la lista');
      resultado.push(...filas);
      if(filas.length<50)return resultado;
    }
  }
  const descargando=new Map();
  function catalogo(db,peticion=movil){
    if(!descargando.has(db.cuenta))descargando.set(db.cuenta,descargar(db,peticion).finally(()=>descargando.delete(db.cuenta)));
    return descargando.get(db.cuenta);
  }
  async function descargar(db,peticion){
    const indice=await paginas(db,peticion,'indice','gps.z.');
    const anteriores=await vigentes(db);
    let cambios=false;
    for(const {clave,updated_at} of indice){
      const id=clave.slice(6);
      if(!uuid(id)||anteriores.some(r=>r.clave===clave&&r.updated_at===updated_at))continue;
      const [fila]=await peticion(db,{tipo:'zona',clave});
      if(!fila||fila.clave!==clave)continue;
      const z=ZonasGPS.validar(fila.valor);
      const entorno=fila.valor.entorno;
      if(!Array.isArray(entorno)||entorno.length>2500||!entorno.every(l=>Array.isArray(l)&&l.length>=2&&l.every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&Math.abs(p[0])<=180&&Math.abs(p[1])<=85)))throw Error('Plano incorrecto');
      const plan=await version(id,z);
      const registro={clave,portatil:true,tipo:'zonaGPS',id:plan,updated_at:fila.updated_at,datos:{...z,idZona:plan,entorno}};
      const i=anteriores.findIndex(r=>r.id===plan);
      for(const r of anteriores)if(r.clave===clave)r.archivada=true;
      if(i<0)anteriores.push(registro);else anteriores[i]=registro;
      cambios=true;
    }
    if(cambios)await db.poner('meta','catalogoGPS',anteriores);
    return cambios;
  }
  // El original editable manda en su dispositivo. La copia de la cuenta puede
  // seguir siendo la versión previa si todavía hay cambios locales sin publicar.
  function combinar(propias,recibidas){
    const claves=new Set(propias.map(z=>z.claveOrigen).filter(Boolean));
    const ids=new Set(propias.map(z=>z.id));
    const remotas=recibidas.filter(z=>!ids.has(z.id)).map(z=>
      claves.has(z.clave)?{...z,archivada:true}:z);
    const porId=new Map(recibidas.map(r=>[r.id,r]));
    return [...propias.map(z=>{
      const r=porId.get(z.id);
      return r&&!r.archivada?{...z,clave:r.clave,datos:{...z.datos,entorno:r.datos.entorno}}:z;
    }),...remotas];
  }
  function unir(cobertura){
    const marcas={};
    for(const tramo of cobertura)for(const [i,m] of Object.entries(tramo)){
      if(/^\d{1,5}$/.test(i)&&Number.isInteger(m)&&m>0&&m<32)marcas[i]=(marcas[i]||0)|m;
    }
    return marcas;
  }
  // Cada práctica tiene clave propia. Reenviar una corrección sustituye solo esa práctica.
  async function subir(db,peticion=movil){
    const catalogo=await vigentes(db);
    if(!catalogo.length)return;
    const ids=equivalencias(catalogo,await db.leer('meta','portatiles')||[]);
    const sesiones=await db.todos();
    for(const r of sesiones){
      if(r.tipo!=='sesion'||!uuid(r.id)||!Number.isSafeInteger(r.alumno_id))continue;
      const retirada=r.deleted||r.retirada;
      const plan=ids.get(r.datos.plan)||r.datos.plan;
      // Una fila de cobertura por zona compartida. Las primeras 24 posiciones
      // identifican la sesión para contar una sola práctica en los solapes.
      // Guardar primero las referencias permite reintentar una respuesta perdida.
      const adicionales='otrasGPS:'+r.id;
      // Antes de la v14 los recorridos adicionales se prometieron solo locales.
      const otras=retirada?[]:(r.datos.zonasLocales||[]).filter(z=>Array.isArray(z.pasadas));
      const anteriores=await db.leer('meta',adicionales)||{};
      let nuevas=false;
      const actuales=new Map();
      for(const z of otras){
        const id=ids.get(z.id)||z.id;
        if(id===plan||!catalogo.some(c=>c.id===id)||!digest(id))continue;
        actuales.set(id,z.cobertura);
        if(!anteriores[id]){
          anteriores[id]={id:r.id.slice(0,24)+(await hash(r.id+':'+id)).slice(0,12)};
          nuevas=true;
        }
      }
      if(Object.keys(anteriores).length){
        if(nuevas)await db.poner('meta',adicionales,anteriores);
        for(const [id,estado] of Object.entries(anteriores)){
          const sello=retirada?'retirada':actuales.has(id)?r.updated_at:'vacia';
          if(estado.sello===sello)continue;
          const clave=await prefijo(db,r.alumno_id)+estado.id;
          const valor=retirada?{deleted:true}:{plan:id,marcas:unir(actuales.get(id)||[])};
          await peticion(db,{tipo:'guardar',clave,valor,alumno_id:r.alumno_id});
          estado.sello=sello;
          await db.poner('meta',adicionales,anteriores);
        }
      }
      if(!retirada&&(!catalogo.some(z=>z.id===plan)||!Array.isArray(r.datos.cobertura)))continue;
      const claveLocal='enviadoGPS:'+r.id;
      const anterior=await db.leer('meta',claveLocal);
      if(anterior===r.updated_at&&!retirada)continue;
      if(retirada&&(!anterior||anterior==='retirada'))continue;
      const clave=await prefijo(db,r.alumno_id)+r.id;
      const valor=retirada?{deleted:true}:{plan,marcas:unir(r.datos.cobertura)};
      await peticion(db,{tipo:'guardar',clave,valor,alumno_id:r.alumno_id});
      await db.poner('meta',claveLocal,retirada?'retirada':r.updated_at);
    }
  }
  async function avances(db,alumno,peticion=movil){
    if(!Number.isSafeInteger(alumno)||alumno<1)return false;
    const raiz=await prefijo(db,alumno);
    const filas=await paginas(db,peticion,'listar',raiz);
    const registros=[];
    for(const {clave,valor} of filas){
      if(!clave.startsWith(raiz)||!uuid(clave.slice(raiz.length))||!digest(valor?.plan)||!valor.marcas||valor.deleted)continue;
      registros.push({id:clave.slice(raiz.length),tipo:'avanceGPS',alumno_id:alumno,datos:{plan:valor.plan,cobertura:[unir([valor.marcas])]}});
    }
    const previa=await db.leer('meta',raiz)||[];
    if(JSON.stringify(previa)===JSON.stringify(registros))return false;
    await db.poner('meta',raiz,registros);return true;
  }
  async function guardados(db,alumno){
    if(!alumno)return [];
    return await db.leer('meta',await prefijo(db,alumno))||[];
  }
  async function retirar(db,alumno){
    const raiz=await prefijo(db,alumno);
    await db.poner('meta',raiz,[]);
    const lista=await paginas(db,enviar,'listar',raiz);
    for(const r of lista)if(!r.valor?.deleted)await enviar(db,{tipo:'retirar',clave:r.clave});
  }
  return {version,publicar,catalogo,vigentes,combinar,subir,avances,guardados,retirar,enviar,unir,equivalencias,prefijo};
})();
if(typeof module!=='undefined')module.exports=SyncZonas;

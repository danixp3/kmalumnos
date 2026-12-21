// Las piezas de dos zonas pueden cortar la misma calle en puntos distintos.
// Agrupar las rectas y partirlas por todos sus extremos evita duplicar el solape.
const ProgresoGPS=(()=>{
  const Z=typeof module==='undefined'?ZonasGPS:require('./zonas');
  const prefijo=id=>id.length===36?id.slice(0,24):id;
  function partes(z){
    return z.datos.vias.flatMap(v=>Z.dividir(v).map(coords=>({nombre:v.nombre||'Sin nombre',coords})));
  }
  function proyectar(lineas,p,datos){
    for(let i=1;i<p.coords.length;i++){
      const a=p.coords[i-1],b=p.coords[i],dx=b[0]-a[0],dy=b[1]-a[1];
      if(!dx&&!dy)continue;
      const eje=Math.abs(dx)>=Math.abs(dy)?0:1,pendiente=eje?dx/dy:dy/dx;
      const ordenada=a[1-eje]-pendiente*a[eje];
      const clave=[eje,Math.round(pendiente*1e8),Math.round(ordenada*1e7)].join('/');
      const [inicio,fin]=a[eje]<b[eje]?[a,b]:[b,a];
      if(!lineas.has(clave))lineas.set(clave,[]);
      const l=lineas.get(clave);
      const tramo={p,datos};
      l.push({x:inicio[eje],p:inicio,tramo,alta:true},{x:fin[eje],p:fin,tramo,alta:false});
    }
  }
  function* intervalos(lineas){
    for(const l of lineas.values()){
      const activos=new Set();
      let previo;
      for(const punto of l.sort((a,b)=>a.x-b.x)){
        if(activos.size&&punto.x-previo.x>1e-10)yield {coords:[previo.p,punto.p],activos};
        if(punto.alta)activos.add(punto.tramo);else activos.delete(punto.tramo);
        previo=punto;
      }
    }
  }
  function registros(s){
    return [...(s.zonasLocales||[]),...(s.cobertura?[{id:s.plan,cobertura:s.cobertura,pasadas:s.pasadas}]:[])];
  }
  function medir(zonas,tramos){
    const resultado=[];
    for(const z of zonas){
      const motor=Z.seguimiento(z.datos);
      const medidas=tramos.map(motor.medir);
      if(medidas.some(m=>Object.keys(m.cobertura).length))resultado.push({id:z.id,nombre:z.datos.nombre,
        cobertura:medidas.map(m=>m.cobertura),pasadas:medidas.map(m=>m.pasadas)});
    }
    return resultado;
  }
  // Solo en memoria. Nunca escribir estimaciones en la sesión ni en la cola de envío.
  function recuperar(zonas,filas){
    const motores=new Map();
    return filas.map(r=>{
      const s=r.datos;
      if(r.tipo!=='sesion'||r.deleted||r.retirada||!Array.isArray(s?.tramos))return r;
      const tramos=s.tramos.filter(t=>Array.isArray(t)&&t.length>1&&t.every(p=>
        Array.isArray(p)&&(p.length===2||p.length>=4)&&Number.isFinite(p[0])&&Number.isFinite(p[1])&&
        Math.abs(p[0])<=180&&Math.abs(p[1])<=85));
      if(!tramos.length)return r;
      const medidas=new Set(registros(s).map(g=>g.id));
      const recuperadas=[];
      for(const z of zonas){
        if(z.archivada||medidas.has(z.id))continue;
        // Si ya se evaluó esta versión con el GPS original, respetar incluso un resultado vacío.
        if(Array.isArray(s.zonasLocales)&&Date.parse(z.updated_at)<=s.inicio)continue;
        if(!motores.has(z.id))motores.set(z.id,Z.seguimiento(z.datos));
        const datos=tramos.map(motores.get(z.id).medirGuardado);
        if(datos.some(m=>Object.keys(m.cobertura).length))recuperadas.push({id:z.id,
          cobertura:datos.map(m=>m.cobertura),pasadas:datos.map(m=>m.pasadas)});
      }
      return {...r,revisada:true,recuperadas};
    });
  }
  function resumen(zonas,filas,seleccion=''){
    const lineas=new Map(),catalogo=new Map(),calles=new Map(),sesiones=new Set(),porZona=new Map();
    const recuperadas=new Set(),revisadas=new Set();
    let total=0,metros=0,repetidos=0;
    for(const z of zonas){
      if(catalogo.has(z.id))continue;
      const visibles=!z.archivada&&(!seleccion||seleccion===z.id);
      if(visibles)porZona.set(z.id,{nombre:z.datos.nombre,metros:0,total:0,centro:[0,0]});
      const piezas=partes(z).map(p=>({...p,id:z.id,visible:visibles,visitas:new Map(),bits:0}));
      catalogo.set(z.id,piezas);
    }
    for(const r of filas){
      if(r.deleted||r.retirada)continue;
      if(r.revisada)revisadas.add(prefijo(r.id));
      for(const grupo of [...registros(r.datos),...(r.recuperadas||[])]){
        const piezas=catalogo.get(grupo.id);
        if(!piezas)continue;
        const marcas={},veces={};
        for(const c of grupo.cobertura)for(const [i,m] of Object.entries(c))marcas[i]=(marcas[i]||0)|m;
        for(const g of grupo.pasadas||[])for(const [i,[ida,vuelta]] of Object.entries(g))veces[i]=(veces[i]||0)+ida+vuelta;
        for(const [i,m] of Object.entries(marcas)){
          const p=piezas[i];if(!p)continue;
          p.bits|=m;
          if(Z.completa(m))p.visitas.set(prefijo(r.id),{n:veces[i]||1,fecha:r.datos.fecha,estimada:r.recuperadas?.includes(grupo)});
        }
      }
    }
    for(const piezas of catalogo.values())for(const p of piezas){
      if(p.visible||Z.completa(p.bits))proyectar(lineas,p,p.visible);
    }
    const tramos=[];
    for(const {coords,activos} of intervalos(lineas)){
      let nombre='',hecho=false,ultima='';
      const visitas=new Map(),incluidas=new Set();
      for(const {p,datos:visible} of activos){
        if(visible){nombre=p.nombre;incluidas.add(p.id)}
        hecho||=Z.completa(p.bits);
        for(const [id,v] of p.visitas){
          if(v.estimada&&p.visible)recuperadas.add(id);
          visitas.set(id,Math.max(visitas.get(id)||0,v.n));
          if(v.fecha>ultima)ultima=v.fecha;
        }
      }
      if(!nombre)continue;
      const longitud=Z.longitud(coords);
      for(const id of incluidas){
        const z=porZona.get(id);z.total+=longitud;
        for(let eje=0;eje<2;eje++)z.centro[eje]+=(coords[0][eje]+coords[1][eje])*.5*longitud;
        if(hecho)z.metros+=longitud;
      }
      total+=longitud;
      if(hecho)metros+=longitud;
      let n=0;
      for(const veces of visitas.values())n+=veces;
      repetidos+=longitud*Math.max(0,n-1);
      const t={nombre,coords,hecho,n,ultima};
      tramos.push(t);
      if(!calles.has(nombre))calles.set(nombre,{nombre,total:0,metros:0,grupos:[],sesiones:new Set(),ultima:'',max:0});
      const c=calles.get(nombre);
      c.grupos.push(coords);c.total+=longitud;
      if(hecho)c.metros+=longitud;
      for(const id of visitas.keys()){sesiones.add(id);c.sesiones.add(id)}
      c.max=Math.max(c.max,n);
      if(ultima>c.ultima)c.ultima=ultima;
    }
    const calcular=(m,t)=>t&&t-m<.00001?100:t?Math.min(99,Math.round(100*m/t)):0;
    for(const z of porZona.values()){
      z.centro=z.centro.map(x=>x/z.total);
      z.porcentaje=calcular(z.metros,z.total);
    }
    const porcentaje=calcular(metros,total);
    return {metros,total,repetidos,porcentaje,calles,tramos,porZona,practicas:sesiones.size,
      recuperadas:recuperadas.size,revisadas:revisadas.size};
  }
  return {resumen,medir,recuperar,registros,prefijo};
})();
if(typeof module!=='undefined')module.exports=ProgresoGPS;

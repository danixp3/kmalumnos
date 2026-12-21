// Coordenadas [longitud, latitud]. Una zona contiene líneas, nunca posiciones de alumnos.
const ZonasGPS=(()=>{
  const {dist}=typeof module==='undefined'?MotorRuta:require('./motor');
  const interpolar=(a,b,t)=>t===1?b:t===0?a:[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
  const longitud=ps=>ps.reduce((m,p,i)=>i?m+dist(ps[i-1],p):0,0);
  const coord=p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite)&&Math.abs(p[0])<=180&&Math.abs(p[1])<=85;
  function validar(z){
    const texto=(t,n)=>typeof t==='string'&&t.length<=n;
    if(z?.version!==1||z.tipo!=='zonaGPS'||!texto(z.nombre,80)||!z.nombre.trim()||
       !Array.isArray(z.vias)||!z.vias.length||z.vias.length>3000)throw Error('Revisa el nombre y las calles de la zona');
    let metros=0,n=0;
    const vias=z.vias.map(({nombre,coords})=>{
      if(!texto(nombre,120)||!Array.isArray(coords)||coords.length<2||(n+=coords.length)>40000||
        !coords.every(coord)||longitud(coords)<5)throw Error('Tramo incorrecto o demasiado corto');
      metros+=longitud(coords);
      if(metros>150000)throw Error('Divide la zona en zonas más pequeñas');
      return {nombre,coords};
    });
    return {tipo:'zonaGPS',version:1,nombre:z.nombre.trim(),vias};
  }
  // Divide siguiendo la geometría, sin enderezar curvas ni dejar una última pieza diminuta.
  function dividir(via){
    const total=longitud(via.coords),n=Math.max(1,Math.round(total/20)),paso=total/n;
    const piezas=[];
    let coords=[via.coords[0]],m=0;
    for(const b of via.coords.slice(1)){
      const a=coords.at(-1),d=dist(a,b);
      if(d<1e-6)continue;
      while(piezas.length<n-1&&(piezas.length+1)*paso<=m+d){
        const p=interpolar(a,b,((piezas.length+1)*paso-m)/d);
        coords.push(p);piezas.push(coords);coords=[p];
      }
      if(dist(coords.at(-1),b)>1e-6)coords.push(b);
      m+=d;
    }
    piezas.push(coords);
    return piezas;
  }
  // Cinco controles transversales por pieza. Repetir el mismo control no suma.
  function seguimiento(zona){
    const piezas=[],rejilla=new Map(),origen=zona.vias[0].coords[0];
    const escala=111320*Math.cos(origen[1]*Math.PI/180);
    const plano=p=>[(p[0]-origen[0])*escala,(p[1]-origen[1])*111320];
    const celda=m=>Math.floor(m/32);
    for(const via of zona.vias)for(const coords of dividir(via)){
      const i=piezas.length,metros=longitud(coords);
      piezas.push({coords,metros,nombre:via.nombre||'Sin nombre'});
      let m=0,j=0;
      for(let k=1;k<coords.length;k++){
        const a=coords[k-1],b=coords[k],d=dist(a,b);
        while(j<5&&(j+.5)*metros/5<=m+d){
          const [x,y]=plano(interpolar(a,b,((j+.5)*metros/5-m)/d));
          const clave=celda(x)+','+celda(y);
          if(!rejilla.has(clave))rejilla.set(clave,[]);
          rejilla.get(clave).push({x,y,i,bit:1<<j++,dx:(b[0]-a[0])*escala/d,dy:(b[1]-a[1])*111320/d});
        }
        m+=d;
      }
    }
    const total=piezas.reduce((s,p)=>s+p.metros,0);
    function paso(a,b,marcas,control,guardado=false){
      const ms=b[2]-a[2];
      if(!guardado&&(!(ms>0&&ms<=12000)||a[3]>20||b[3]>20))return;
      const [x,y]=plano(a),[u,v]=plano(b),dx=u-x,dy=v-y,d=Math.hypot(dx,dy);
      // Al simplificar se pierden la hora y la precisión. Exigir mayor
      // coincidencia geométrica y descartar rectas demasiado largas.
      if(d<3||(guardado?d>200:d>65||d>10+ms*.04))return;
      const cercanos=[];
      for(let i=celda(Math.min(x,u)-11);i<=celda(Math.max(x,u)+11);i++){
        for(let j=celda(Math.min(y,v)-11);j<=celda(Math.max(y,v)+11);j++){
          for(const c of rejilla.get(i+','+j)||[]){
            const sentido=(dx*c.dx+dy*c.dy)/d;
            if(Math.abs(sentido)<(guardado ? .92 : .78))continue;
            const avance=((c.x-x)*c.dx+(c.y-y)*c.dy)/sentido;
            if(avance<0||avance>d)continue;
            const error=Math.hypot(c.x-x-dx*avance/d,c.y-y-dy*avance/d);
            if(error<=(guardado?6:10))cercanos.push({c,avance,error,sentido});
          }
        }
      }
      // Si dos calzadas paralelas son indistinguibles, no dar ninguna por hecha.
      let cambio=false;
      for(const {c,avance,error,sentido} of cercanos){
        if(!control&&marcas[c.i]&c.bit)continue;
        if(cercanos.some(o=>o.c.i!==c.i&&Math.abs(o.avance-avance)<4&&o.error<=error+1&&
           Math.abs((o.c.x-c.x)*c.dy-(o.c.y-c.y)*c.dx)>2))continue;
        control?.(c.i,c.bit,Math.sign(sentido));
        if(marcas[c.i]&c.bit)continue;
        marcas[c.i]=(marcas[c.i]||0)|c.bit;
        cambio=true;
      }
      return cambio;
    }
    const registrar=t=>{
      const marcas={};
      for(let i=1;i<t.length;i++)paso(t[i-1],t[i],marcas);
      return marcas;
    };
    // Una visita necesita tres controles distintos en el mismo sentido.
    // El ruido de una parada no abre otra visita. Las pausas separan los tramos.
    function medirTramo(t,historico){
      const cobertura={},pasadas={},estado=new Map();
      let distancia=0;
      function cruzar(i,bit,signo){
        let p=estado.get(i);
        if(!p||p.signo!==signo||distancia-p.distancia>Math.max(45,piezas[i].metros*2)){
          p={signo,bits:0,contada:false};estado.set(i,p);
        }
        p.distancia=distancia;p.bits|=bit;
        if(!p.contada&&completa(p.bits)){
          p.contada=true;
          const veces=pasadas[i]??=[0,0];
          veces[signo>0?0:1]++;
        }
      }
      for(let j=1;j<t.length;j++){
        const a=t[j-1],b=t[j];
        distancia+=dist(a,b);
        const guardado=historico&&a.length===2&&b.length===2;
        if(b[2]-a[2]>12000||dist(a,b)>(guardado?200:65)||a[3]>20||b[3]>20)estado.clear();
        paso(a,b,cobertura,cruzar,guardado);
      }
      // Nunca combinar fragmentos de distintas pausas para acreditar
      // una pieza antigua. Exigir una pasada dentro del mismo tramo.
      if(historico)for(const i of Object.keys(cobertura))if(!pasadas[i])delete cobertura[i];
      return {cobertura,pasadas};
    }
    function combinar(destino,grupos){
      for(const g of grupos)for(const [i,m] of Object.entries(g))destino[i]=(destino[i]||0)|m;
      return destino;
    }
    function resumen(marcas){
      const hechas=[],faltan=[],pendientes=new Map();
      let metros=0;
      for(const [i,p] of piezas.entries()){
        const m=marcas[i]||0;
        if(completa(m)){
          hechas.push(p.coords);metros+=p.metros;
        }else{
          faltan.push(p.coords);
          if(!pendientes.has(p.nombre))pendientes.set(p.nombre,{metros:0,grupos:[]});
          const resto=pendientes.get(p.nombre);
          resto.metros+=p.metros;resto.grupos.push(p.coords);
        }
      }
      const porcentaje=faltan.length?Math.min(99,Math.round(100*metros/total)):100;
      return {hechas,faltan,pendientes,metros,total,porcentaje};
    }
    return {paso,registrar,medir:t=>medirTramo(t,false),medirGuardado:t=>medirTramo(t,true),combinar,resumen,total};
  }
  const completa=m=>(m&1)+((m>>1)&1)+((m>>2)&1)+((m>>3)&1)+((m>>4)&1)>=3;
  const distancia=m=>m>=1000?(m/1000).toFixed(1).replace('.',',')+' km':Math.round(m)+' m';
  return {validar,interpolar,longitud,seguimiento,distancia,dividir,completa};
})();
if(typeof module!=='undefined')module.exports=ZonasGPS;

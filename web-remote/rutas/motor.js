// Funciones compartidas por Electron, el móvil y las pruebas.
const MotorRuta = (() => {
  const xinzo={id:'xinzo-ourense',nombre:'Xinzo de Limia ↔ Ourense',origen:'Xinzo de Limia',destino:'Ourense',
    puntos:[[-7.7246,42.0635],[-7.8641,42.3367]],radios:[1800,3900]};
  const dist = (a,b) => Math.hypot((a[0]-b[0])*111320*Math.cos(a[1]*Math.PI/180),(a[1]-b[1])*111320);
  function segmento(p,a,b) {
    const x=b[0]-a[0],y=b[1]-a[1],escala=Math.cos(p[1]*Math.PI/180)**2;
    const t=Math.max(0,Math.min(1,((p[0]-a[0])*x*escala+(p[1]-a[1])*y)/(x*x*escala+y*y||1)));
    return dist(p,[a[0]+x*t,a[1]+y*t]);
  }
  function simplificar(linea,metros=5) {
    if(linea.length<3) return linea.map(p=>p.slice(0,2));
    const fin=linea.length-1, guardar=new Set([0,fin]), cola=[[0,fin]];
    while(cola.length) {
      const [a,b]=cola.pop();
      let max=metros, corte;
      for(let i=a+1;i<b;i++){
        const d=segmento(linea[i],linea[a],linea[b]);
        if(d>max){max=d;corte=i}
      }
      if(corte){guardar.add(corte);cola.push([a,corte],[corte,b])}
    }
    return [...guardar].sort((a,b)=>a-b).map(i=>linea[i].slice(0,2));
  }
  function tramos(lecturas,pausas=[]) {
    const grupos=[];
    let ant;
    for(const p of lecturas){
      if(!ant || p[2]<=ant[2] || p[2]-ant[2]>30000 || dist(p,ant)>200 || pausas.some(t=>ant[2]<t && t<=p[2])) grupos.push([]);
      grupos.at(-1).push(p); ant=p;
    }
    return grupos;
  }
  // Las maniobras se definen mediante una secuencia ordenada de coordenadas.
  function paso(linea,punto) {
    let i=0;
    for(const p of linea) if(dist(p,punto.coords[i])<= (punto.coords.length>1?17:25) && ++i===punto.coords.length) return true;
    return false;
  }
  function estado(p,sesiones,zonas=[]) {
    const lista=sesiones.filter(s=>s.visitas?.includes(p.id)).sort((a,b)=>b.inicio-a.inicio);
    const valor=lista.find(s=>s.marcas?.[p.id])?.marcas[p.id];
    const veces=lista.length+(p.zonaHistorica?zonas.filter(z=>z===p.zonaHistorica).length:0);
    return {veces,valor,estado:valor==='bien'?'Dominado':valor==='repetir'?'Reforzar':veces?'Visitado':'Pendiente'};
  }
  function expandir(paradas){return paradas.flatMap(p=>p.coords)}
  function decodificar(s) {
    let i=0,x=0,y=0;
    const numero=()=>{let n=0,k=0,b;do{if(i>=s.length||k>30)throw Error('Trazado incorrecto');b=s.charCodeAt(i++)-63;n|=(b&31)<<k;k+=5}while(b>=32);return n&1?~(n>>1):n>>1};
    const linea=[];
    while(i<s.length){y+=numero();x+=numero();linea.push([x/1e6,y/1e6])}
    return linea;
  }
  async function calcular(paradas,peticion) {
    if(paradas.length<2)throw Error('Añade salida y destino');
    const locations=expandir(paradas).map(([lon,lat])=>({lon,lat}));
    if(locations.length>64)throw Error('El recorrido admite hasta 64 puntos, incluidas las maniobras');
    if(locations.some(({lat,lon})=>!Number.isFinite(lat)||!Number.isFinite(lon)||Math.abs(lat)>85||Math.abs(lon)>180))throw Error('Punto fuera del mapa');
    const {trip}=await peticion({locations,costing:'auto',language:'es-ES',units:'kilometers',shape_format:'polyline6'});
    if(!trip?.legs?.length) throw Error('Sin ruta por carretera para estos puntos');
    const linea=[],giros=[];
    for(const l of trip.legs) {
      const offset=linea.length;
      for(const m of l.maneuvers||[])giros.push({i:offset+m.begin_shape_index,texto:m.instruction,calles:m.street_names||[]});
      linea.push(...(l.coords||decodificar(l.shape)));
    }
    if(linea.length<2||!Number.isFinite(trip.summary?.length)||!Number.isFinite(trip.summary?.time))throw Error('Recorrido incompleto');
    return {linea,giros,km:trip.summary.length,min:Math.ceil(trip.summary.time/60)};
  }
  async function sugerir({inicio,fin,candidatos,sesiones,zonas,modo,minutos,margen,calculo,vigente=()=>true}) {
    const prioridad=p=>{
      const e=estado(p,sesiones,zonas);
      if(e.valor==='bien')return 0;
      if(e.valor==='repetir')return modo==='nuevo'?40:100;
      return e.veces?15/(1+e.veces):modo==='refuerzo'?40:90;
    };
    // Calcular el historial una vez por candidato, no cada vez que se comparan dos.
    const orden=candidatos.filter(p=>p!==inicio&&p!==fin&&(!p.id||p.id!==inicio.id&&p.id!==fin.id))
      .map(p=>({p,peso:prioridad(p),distancia:segmento(p.coords[0],inicio.coords.at(-1),fin.coords[0])}))
      .filter(x=>x.peso>0).sort((a,b)=>b.peso-a.peso||a.distancia-b.distancia).map(x=>x.p);
    let paradas=[inicio,fin],ruta=await calculo(paradas);
    if(ruta.min+margen>minutos)throw Error('Ni el trayecto directo cabe con ese margen');
    for(const p of orden.slice(0,10)) {
      if(!vigente())break;
      if(expandir(paradas).length+p.coords.length>64)continue;
      if(p.coords.length===1&&paradas.some(x=>x.coords.length===1&&dist(x.coords[0],p.coords[0])<8))continue;
      let coste=Infinity,pos=1;
      for(let j=1;j<paradas.length;j++){
        const a=paradas[j-1].coords.at(-1),b=paradas[j].coords[0];
        const d=dist(a,p.coords[0])+dist(p.coords.at(-1),b)-dist(a,b);
        if(d<coste){coste=d;pos=j}
      }
      const prueba=paradas.slice();prueba.splice(pos,0,p);
      let r;
      try{r=await calculo(prueba)}catch(e){
        if(!e.sinRuta)throw e;
        continue;
      }
      if(r.min+margen<=minutos){paradas=prueba;ruta=r}
      if(paradas.length>=7)break;
    }
    return {paradas,ruta};
  }
  const distancias=new WeakMap();
  function guia(ruta,p,desde=0) {
    const {linea,giros}=ruta;
    let acumulada=distancias.get(linea);
    if(!acumulada){
      acumulada=new Float64Array(linea.length);
      for(let j=1;j<linea.length;j++)acumulada[j]=acumulada[j-1]+dist(linea[j-1],linea[j]);
      distancias.set(linea,acumulada);
    }
    let d=Infinity,i=desde;
    // En cruces y vueltas por la misma calle favorecemos la continuación del tramo actual.
    for(let j=Math.max(1,desde);j<linea.length;j++){
      if(d<25&&acumulada[j-1]-acumulada[i]>80)break;
      const m=segmento(p,linea[j-1],linea[j]);
      if(m+1<d){i=j;d=m}
      if(m<1)break;
    }
    if(d>55)return {i:desde,desvio:true,texto:'Fuera del recorrido'};
    const giro=giros.find(g=>g.i>=i);
    if(!giro)return {i,desvio:false,texto:'Destino próximo'};
    const metros=dist(p,linea[i])+acumulada[giro.i]-acumulada[i];
    return {i,desvio:false,texto:giro.texto,metros:Math.round(metros)};
  }
  function vence(a,anterior,hoy){
    if(!['apto','aprobado','baja'].includes(a.estado))return null;
    if(anterior)return anterior;
    const fin=(a.estado==='baja'&&a.fecha_baja)||a.fecha_fin||hoy;
    const d=new Date(fin+'T12:00:00Z');
    if(!Number.isFinite(d.getTime()))return null;
    const dia=d.getUTCDate();
    d.setUTCMonth(d.getUTCMonth()+7,0);
    d.setUTCDate(Math.min(dia,d.getUTCDate()));
    return d.toISOString().slice(0,10);
  }
  return {xinzo,vence,dist,segmento,simplificar,tramos,paso,estado,expandir,calcular,sugerir,guia,decodificar};
})();
if(typeof module!=='undefined')module.exports=MotorRuta;

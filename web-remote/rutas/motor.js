// Funciones compartidas por Electron, el móvil y las pruebas.
const MotorRuta = (() => {
  const dist = (a,b) => Math.hypot((a[0]-b[0])*111320*Math.cos(a[1]*Math.PI/180),(a[1]-b[1])*111320);
  function segmento(p,a,b) {
    const x=b[0]-a[0], y=b[1]-a[1];
    const t=Math.max(0,Math.min(1,((p[0]-a[0])*x+(p[1]-a[1])*y)/(x*x+y*y||1)));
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
      if(!ant || p[2]-ant[2]>30000 || dist(p,ant)>200 || pausas.some(t=>ant[2]<t && t<=p[2])) grupos.push([]);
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
    const {trip}=await peticion({locations,costing:'auto',language:'es-ES',units:'kilometers',shape_format:'polyline6'});
    if(!trip?.legs?.length) throw Error('Sin ruta por carretera para estos puntos');
    const linea=[],giros=[];
    for(const l of trip.legs) {
      const offset=linea.length;
      for(const m of l.maneuvers||[])giros.push({i:offset+m.begin_shape_index,texto:m.instruction,calles:m.street_names||[]});
      linea.push(...(l.coords||decodificar(l.shape)));
    }
    return {linea,giros,km:trip.summary.length,min:Math.ceil(trip.summary.time/60)};
  }
  async function sugerir({inicio,fin,candidatos,sesiones,zonas,modo,minutos,margen,calculo}) {
    const prioridad=p=>{
      const e=estado(p,sesiones,zonas);
      if(e.valor==='bien')return 0;
      if(e.valor==='repetir')return modo==='nuevo'?40:100;
      return e.veces?15/(1+e.veces):modo==='refuerzo'?40:90;
    };
    const orden=candidatos.filter(p=>prioridad(p)>0).sort((a,b)=>prioridad(b)-prioridad(a)||
      segmento(a.coords[0],inicio.coords[0],fin.coords[0])-segmento(b.coords[0],inicio.coords[0],fin.coords[0]));
    let paradas=[inicio,fin],ruta=await calculo(paradas);
    if(ruta.min+margen>minutos)throw Error('Ni el trayecto directo cabe con ese margen');
    for(const p of orden.slice(0,10)) {
      let coste=Infinity,pos=1;
      for(let j=1;j<paradas.length;j++){
        const a=paradas[j-1].coords.at(-1),b=paradas[j].coords[0];
        const d=dist(a,p.coords[0])+dist(p.coords.at(-1),b)-dist(a,b);
        if(d<coste){coste=d;pos=j}
      }
      const prueba=paradas.slice();prueba.splice(pos,0,p);
      const r=await calculo(prueba);
      if(r.min+margen<=minutos){paradas=prueba;ruta=r}
      if(paradas.length>=7)break;
    }
    return {paradas,ruta};
  }
  function guia(ruta,p,desde=0) {
    let d=Infinity,i=desde;
    for(let j=Math.max(1,desde-2);j<ruta.linea.length;j++){
      const m=segmento(p,ruta.linea[j-1],ruta.linea[j]);
      if(m<d){i=j;d=m}
      if(m<10)break;
    }
    const giro=ruta.giros.find(g=>g.i>=i);
    return {i:d>55?desde:i,desvio:d>55,texto:d>55?'Fuera del recorrido':giro?.texto||'Destino próximo'};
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
  return {vence,dist,segmento,simplificar,tramos,paso,estado,expandir,calcular,sugerir,guia,decodificar};
})();
if(typeof module!=='undefined')module.exports=MotorRuta;

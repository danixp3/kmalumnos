// Cartografía local de apoyo. Solo se consulta para los dos extremos de un corte.
const RedCortes=(()=>{
  const Motor=typeof module==='undefined'?MotorRuta:require('./motor');
  const {dist}=Motor;
  const dentro=([x,y],b)=>x>=b[0]&&x<=b[2]&&y>=b[1]&&y<=b[3];
  function direccion(a,b){
    const x=(b[0]-a[0])*Math.cos(a[1]*Math.PI/180),y=b[1]-a[1],d=Math.hypot(x,y);
    return d?[x/d,y/d]:null;
  }
  const coseno=(u,v)=>u&&v?u[0]*v[0]+u[1]*v[1]:0;
  function proyectar(p,a,b){
    const x=b[0]-a[0],y=b[1]-a[1],k=Math.cos(p[1]*Math.PI/180)**2;
    const t=Math.max(0,Math.min(1,((p[0]-a[0])*x*k+(p[1]-a[1])*y)/(x*x*k+y*y||1)));
    return [a[0]+x*t,a[1]+y*t];
  }

  // Los vértices del grafo son los cruces reales de OSM. Las formas intermedias
  // se conservan para dibujar curvas y proyectar el GPS entre dos cruces.
  function crear({b,puntos,vias,giros}){
    const salidas=new Map(),reglas=new Map(),rejilla=new Map();
    const celda=x=>Math.floor(x*250);
    function agregar(m,k,v){
      if(!m.has(k))m.set(k,[]);
      m.get(k).push(v);
    }
    for(const p of puntos){p[0]/=1e6;p[1]/=1e6}
    for(const [via,nodo,destino,solo] of giros)agregar(reglas,nodo,{via,destino,solo});
    for(const [via,unico,velocidad,ids] of vias){
      const linea=ids.map(i=>puntos[i]);
      const metros=[0],celdas=new Set();
      for(let i=1;i<linea.length;i++){
        const a=linea[i-1],z=linea[i];
        metros.push(metros[i-1]+dist(a,z));
        for(let x=celda(Math.min(a[0],z[0])-.0003);x<=celda(Math.max(a[0],z[0])+.0003);x++)
          for(let y=celda(Math.min(a[1],z[1])-.0003);y<=celda(Math.max(a[1],z[1])+.0003);y++)celdas.add(x+','+y);
      }
      if(!metros.at(-1))continue;
      const tramo={via,linea,metros,velocidad,arcos:[]};
      for(const k of celdas)agregar(rejilla,k,tramo);
      for(const inverso of unico?[false]:[false,true]){
        const origen=inverso?ids.at(-1):ids[0],fin=inverso?ids[0]:ids.at(-1);
        const arco={origen,fin,inverso,tramo,m:metros.at(-1)};
        tramo.arcos.push(arco);agregar(salidas,origen,arco);
      }
    }
    function candidatos(p,rumbo){
      const lista=[];
      for(const tramo of rejilla.get(celda(p[0])+','+celda(p[1]))||[]){
        const {linea,metros}=tramo;
        for(let i=1;i<linea.length;i++){
          const a=linea[i-1],z=linea[i],q=proyectar(p,a,z),d=dist(p,q);
          if(d>18)continue;
          const angulo=coseno(rumbo,direccion(a,z));
          for(const arco of tramo.arcos){
            const ajuste=arco.inverso?-angulo:angulo;
            if(rumbo&&ajuste<.2)continue;
            const m=metros[i-1]+dist(a,q);
            const candidato={arco,q,offset:arco.inverso?arco.m-m:m,error:d+(1-ajuste)*12};
            const otro=lista.find(c=>c.arco===arco&&Math.abs(c.offset-candidato.offset)<30);
            if(!otro)lista.push(candidato);
            else if(candidato.error<otro.error)Object.assign(otro,candidato);
          }
        }
      }
      return lista.sort((a,b)=>a.error-b.error).filter(c=>c.error<=lista[0].error+5).slice(0,4);
    }
    function permitido(antes,despues){
      if(antes.tramo===despues.tramo&&antes.inverso!==despues.inverso)return false;
      const normas=reglas.get(antes.fin);
      return !normas||!normas.some(g=>g.via===antes.tramo.via&&
        (g.solo?g.destino!==despues.tramo.via:g.destino===despues.tramo.via));
    }
    // A* acotado. Llegar por calles diferentes al mismo nodo puede cambiar los giros permitidos.
    function buscar(inicio,fin,max,evitar){
      const pendientes=[],mejor=new Map();
      function poner(arco,m,previo){
        const estimado=m+dist(puntos[arco.fin],fin.q);
        if(estimado>max||mejor.get(arco)<=m)return;
        mejor.set(arco,m);
        const paso={arco,m,previo,estimado};
        let i=pendientes.length;
        while(i&&pendientes[(i-1)>>1].estimado>estimado){
          pendientes[i]=pendientes[(i-1)>>1];i=(i-1)>>1;
        }
        pendientes[i]=paso;
      }
      function sacar(){
        const primero=pendientes[0],ultimo=pendientes.pop();
        if(pendientes.length){
          let i=0;
          while(2*i+1<pendientes.length){
            let j=2*i+1;
            if(pendientes[j+1]?.estimado<pendientes[j].estimado)j++;
            if(pendientes[j].estimado>=ultimo.estimado)break;
            pendientes[i]=pendientes[j];i=j;
          }
          pendientes[i]=ultimo;
        }
        return primero;
      }
      if(inicio.arco===fin.arco&&fin.offset>=inicio.offset)return [inicio.arco];
      poner(inicio.arco,inicio.arco.m-inicio.offset,null);
      let ganador=null;
      for(let n=0;pendientes.length&&n<4500;n++){
        const paso=sacar();
        if(paso.estimado>max)break;
        if(paso.m>mejor.get(paso.arco))continue;
        if(paso.arco.fin===fin.arco.origen&&permitido(paso.arco,fin.arco)&&paso.m+fin.offset<=max){
          ganador=paso;max=paso.m+fin.offset;
        }
        for(const sig of salidas.get(paso.arco.fin)||[]){
          if(sig.tramo!==evitar&&permitido(paso.arco,sig))poner(sig,paso.m+sig.m,paso);
        }
      }
      if(!ganador)return null;
      const pasos=[fin.arco];
      for(let p=ganador;p;p=p.previo)pasos.push(p.arco);
      return pasos.reverse();
    }
    function dibujar(arcos,inicio,fin){
      const linea=[inicio.q];
      let m=0,segundos=0;
      for(const [i,arco] of arcos.entries()){
        const desde=i===0?inicio.offset:0,hasta=i===arcos.length-1?fin.offset:arco.m;
        m+=hasta-desde;segundos+=(hasta-desde)*3.6/arco.tramo.velocidad;
        const {linea:forma,metros}=arco.tramo;
        for(let j=1;j<forma.length;j++){
          const k=arco.inverso?forma.length-1-j:j,d=arco.inverso?arco.m-metros[k]:metros[k];
          if(d>desde&&d<hasta)linea.push(forma[k]);
        }
        linea.push(i===arcos.length-1?fin.q:puntos[arco.fin]);
      }
      return {inicio,fin,arcos,linea,m,segundos,coste:m+3*(inicio.error+fin.error)};
    }
    function calcular(a,z,antes,despues,max,segundos){
      const posibles=[],finales=candidatos(z,despues);
      function probar(inicio,fin,limite,evitar){
        const arcos=buscar(inicio,fin,limite,evitar);
        if(!arcos)return;
        const r=dibujar(arcos,inicio,fin);
        if(r.m<=limite&&r.segundos<=segundos*1.6+3)posibles.push(r);
      }
      for(const ini of candidatos(a,antes))for(const fin of finales)probar(ini,fin,max);
      if(!posibles.length)return null;
      const r=posibles.sort((a,b)=>a.coste-b.coste)[0];
      // Buscar también una alternativa que evite el tramo central.
      if(r.arcos.length>=3&&r.m>70)probar(r.inicio,r.fin,r.m*1.12,r.arcos[Math.floor(r.arcos.length/2)].tramo);
      for(const otra of posibles){
        if(otra===r||otra.coste>r.coste*1.12+5)continue;
        if(otra.linea.some(p=>!r.linea.slice(1).some((q,j)=>Motor.segmento(p,r.linea[j],q)<19)))return null;
      }
      return [a,...r.linea,z];
    }
    return {contiene:p=>dentro(p,b),calcular};
  }
  return {crear,direccion,coseno,proyectar};
})();
if(typeof module!=='undefined')module.exports=RedCortes;

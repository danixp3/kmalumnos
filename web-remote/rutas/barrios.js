// Centros aproximados de OpenStreetMap (Geofabrik Galicia, ODbL). Son referencias,
// no límites oficiales. Recortamos cada propuesta a medio camino de sus vecinas.
const BarriosGPS=(()=>{
  const ciudades={
    Ourense:[
      ['Centro',-7.8649,42.3439,'Centro de Ourense'],
      ['A Ponte',-7.869,42.3484,'El Puente','Puente'],
      ['O Couto',-7.8736,42.3412,'El Couto'],
      ['O Vinteún',-7.8656,42.3555,'21','O 21','Vinte e un','Veintiuno'],
      ['As Lagoas',-7.8563,42.3474,'Las Lagunas'],
      ['A Carballeira',-7.8725,42.3306],
      ['Casco Vello',-7.8639,42.3358,'Casco antiguo','Casco histórico','Zona vieja'],
      ['San Francisco',-7.8573,42.3345],['Mariñamansa',-7.8622,42.3186],
      ['O Posío',-7.8634,42.3286],['O Polvorín',-7.8684,42.3233],
      ['Barrocás',-7.8517,42.3269],['Vista Fermosa',-7.8803,42.3422,'Vistahermosa'],
      ['San Rosendo',-7.8789,42.3514],['Peliquín',-7.8605,42.353],
      ['Oira',-7.8557,42.3541],['O Fonsillón',-7.8753,42.319],
      ['A Pereira',-7.8611,42.3639],['Finca Fierro',-7.885,42.3247]
    ],
    'Xinzo de Limia':[
      ['Centro',-7.7245,42.0638,'Centro de Xinzo'],
      ['O Barrio de Abaixo',-7.7287,42.0638,'Barrio de abajo'],
      ['As Casas Baratas',-7.7275,42.0649],['Vilasana',-7.7186,42.0604]
    ]
  };
  // Los puntos de referencia no alteran la división de barrios. Un nombre
  // compuesto ofrece alternativas independientes, nunca una unión automática.
  const lugares=[
    ['A Valenzá',-7.87742,42.32152,650],
    ['Estación de tren',-7.873,42.35084,320,'Estación','Estación de Ourense'],
    ['Jefatura de Tráfico',-7.86262,42.34435,250,'Jefatura','DGT'],
    ['Hospital universitario',-7.85954,42.3247,380,'Hospital','CHUO'],
    ['Paco Paz',-7.8637,42.31667,400],
    ['Carmelitas',-7.86158,42.33659,260,'San Francisco Carmelitas'],
    ['Portovello',-7.85837,42.34623,300],
    ['Auditorio',-7.86057,42.33768,280,'Laboral Auditorio'],
    ['Universidade Laboral',-7.85952,42.32008,320,'Laboral','Laboral Auditorio'],
    ['Progreso · Ervedelo',-7.8667615,42.3399228,95,'Giro Progreso Ervedelo'],
    ['Rúa Salvador Dalí',-7.87183,42.34176,190,'Dalí','Salvador Dalí'],
    ['Encoro de Velle',-7.85083,42.35778,340,'Embalse Velle','Embalse de Velle'],
    ['A Farixa',-7.86846,42.32341,380],
    ['O Piñeiral',-7.8667,42.31022,410],
    ['Novo Piñeiral',-7.86993,42.31539,370,'Piñeiral'],
    ['Avenida de Bos Aires',-7.85307,42.34202,650,'Avda Buenos Aires','Avenida de Buenos Aires','Bos Aires'],
    ['Parque Barbaña',-7.86742,42.33627,280,'Parque do Barbaña']
  ];
  const normalizar=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
    .replace(/[^a-z0-9]+/g,' ').trim().replace(/^barrio (de )?/,'').replace(/^(a|o|as|os|el|la|las|los) /,'');
  function catalogo(ciudad){
    const barrios=Object.entries(ciudades).filter(([c])=>!ciudad||c===ciudad).flatMap(([c,lista])=>
      lista.map(([nombre,x,y,...alias])=>({ciudad:c,nombre,x,y,alias})));
    if(!ciudad||ciudad==='Ourense')for(const [nombre,x,y,radio,...alias] of lugares){
      barrios.push({ciudad:'Ourense',nombre,x,y,radio,alias});
    }
    return barrios;
  }
  function buscar(nombre,ciudad){
    const clave=normalizar(nombre);
    return catalogo(ciudad).filter(b=>[b.nombre,...b.alias].some(n=>normalizar(n)===clave));
  }
  function contorno(b,radio=b.radio||800){
    const mx=111320*Math.cos(b.y*Math.PI/180),my=111320;
    let ps=[[-radio,-radio],[radio,-radio],[radio,radio],[-radio,radio]];
    if(b.radio)return ps.map(([x,y])=>[b.x+x/mx,b.y+y/my]);
    for(const vecino of catalogo(b.ciudad)){
      if(vecino.radio)continue;
      const dx=(vecino.x-b.x)*mx,dy=(vecino.y-b.y)*my;
      if(!dx&&!dy)continue;
      const lado=([x,y])=>x*dx+y*dy-(dx*dx+dy*dy)/2;
      const recorte=[];
      for(let i=0;i<ps.length;i++){
        const a=ps[i],c=ps[(i+1)%ps.length],u=lado(a),v=lado(c);
        if(u<=0)recorte.push(a);
        if((u<0&&v>0)||(v<0&&u>0))recorte.push(a.map((x,j)=>x+(c[j]-x)*u/(u-v)));
      }
      ps=recorte;
    }
    return ps.map(([x,y])=>[b.x+x/mx,b.y+y/my]);
  }
  let indice;
  async function leer(){
    const r=await fetch('rutas/calles-barrios.bin?v=18');
    if(!r.ok||!r.body)throw Error('Conecta el dispositivo para obtener las calles.');
    return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).json();
  }
  async function calles([o,s,e,n]){
    indice??=leer().catch(error=>{indice=null;throw error});
    const area=(await indice).find(([[a,b,c,d]])=>o>=a&&s>=b&&e<=c&&n<=d);
    if(!area)throw Error('La edición móvil cubre Ourense y Xinzo. Para otras zonas usa el ordenador.');
    const salida=[];
    for(const [id,nombre,coords] of area[1]){
      if(coords.every(p=>p[0]<o)||coords.every(p=>p[0]>e)||coords.every(p=>p[1]<s)||coords.every(p=>p[1]>n))continue;
      salida.push({id,nombre,coords});
      if(salida.length>3000)throw Error('Hay demasiadas calles. Divide el terreno en partes.');
    }
    return salida;
  }
  return {catalogo,normalizar,buscar,contorno,calles};
})();
if(typeof module!=='undefined')module.exports=BarriosGPS;

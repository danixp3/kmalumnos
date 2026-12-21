// En ruta se consultan las zonas del PC y del teléfono. Cada sesión aporta sus marcas.
const ZonaMovil=(()=>{
  async function importar(contenido,db){
    const zona=ZonasGPS.validar(contenido);
    const iguales=SyncZonas.equivalencias(await SyncZonas.vigentes(db),[{id:'archivo',tipo:'zonaGPS',datos:zona}]);
    if(iguales.has('archivo'))return (await SyncZonas.vigentes(db)).find(z=>z.id===iguales.get('archivo'));
    const bytes=new TextEncoder().encode(JSON.stringify(zona));
    const huella=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).join('-');
    const lista=await db.leer('meta','portatiles')||[];
    const existe=lista.find(r=>r.tipo==='zonaGPS'&&r.huella===huella);
    if(existe)return existe;
    const repetida=lista.some(r=>r.tipo==='zonaGPS'&&r.datos.nombre===zona.nombre);
    if(repetida){
      const base=zona.nombre;
      let n=2;
      do{zona.nombre=base+' ('+n+')';n++}while(lista.some(r=>r.datos.nombre===zona.nombre));
    }
    const id=crypto.randomUUID();
    const r={tipo:'zonaGPS',portatil:true,huella,id,updated_at:new Date().toISOString(),datos:{...zona,idZona:id}};
    await db.poner('meta','portatiles',[...lista,r]);
    return r;
  }
  function acumulado(motor,id,sesiones){
    return motor.combinar({},sesiones.flatMap(s=>s.plan===id?s.cobertura||[]:
      s.zonasLocales?.find(z=>z.id===id)?.cobertura||[]));
  }
  function previa(zona,id,sesiones){
    const motor=ZonasGPS.seguimiento(zona);
    return motor.resumen(acumulado(motor,id,sesiones));
  }
  function dibujar(v,r){
    v.lineas('zona-pendiente',r.faltan,'muted',3,true);
    v.lineas('zona-recorrida',r.hechas,'verde',5);
    v.info(r.faltan.length?r.porcentaje+' % · Faltan '+ZonasGPS.distancia(r.total-r.metros):'100 % · Zona completa');
  }
  function limpiar(v){
    v.quitarRotulos?.();
    v.d.classList.remove('zg-plano');
    if(v.map.getSource('zona-entorno'))v.lineas('zona-entorno',[],'line',3);
    if(v.map.getSource('zona-pendiente'))v.lineas('zona-pendiente',[],'muted',3,true);
    if(v.map.getSource('zona-recorrida'))v.lineas('zona-recorrida',[],'verde');
  }
  function mostrar(v,zona,id,sesiones){
    plano(v,zona);
    dibujar(v,previa(zona,id,sesiones));
    v.encuadrar(zona.vias.flatMap(c=>c.coords));
  }
  function plano(v,zona){
    v.quitarRotulos?.();
    v.d.classList.toggle('zg-plano',!!zona.entorno);
    if(zona.entorno||v.map.getSource('zona-entorno'))v.lineas('zona-entorno',zona.entorno||[],'line',3);
    if(!zona.entorno)return;
    // Pocos nombres, sin chinchetas, solo donde no hay cartografía descargada.
    const candidatas=zona.vias.filter(c=>c.nombre).map(c=>({...c,m:ZonasGPS.longitud(c.coords)})).sort((a,b)=>b.m-a.m);
    const rotulos=[];
    function borrar(){for(const r of rotulos)r.remove();rotulos.length=0}
    function rotular(){
      borrar();
      const {clientWidth:w,clientHeight:h}=v.map.getContainer(),vistos=new Set(),cajas=[];
      for(const {nombre,coords} of candidatas){
        if(vistos.has(nombre))continue;
        const p=ZonasGPS.interpolar(coords[0],coords.at(-1),.5);
        const {x,y}=v.map.project(p);
        const mitad=Math.min(75,nombre.length*3.2+6);
        if(x<mitad||x>w-mitad||y<100||y>h-32||cajas.some(c=>Math.abs(x-c.x)<mitad+c.mitad+8&&Math.abs(y-c.y)<38))continue;
        const el=document.createElement('span');el.className='zg-rotulo';el.textContent=nombre;
        rotulos.push(new maplibregl.Marker({element:el,offset:[0,-15]}).setLngLat(p).addTo(v.map));
        vistos.add(nombre);cajas.push({x,y,mitad});
        if(rotulos.length>=6)break;
      }
    }
    v.map.on('moveend',rotular);rotular();
    v.quitarRotulos=()=>{v.map.off('moveend',rotular);borrar()};
  }
  function crear(v,zona,F,datos,revision){
    plano(v,zona);
    const motor=ZonasGPS.seguimiento(zona);
    const sesiones=datos.filter(r=>['sesion','avanceGPS'].includes(r.tipo)&&r.alumno_id===F.alumno_id&&r.id!==F.gpsId).map(r=>r.datos);
    const anteriores=acumulado(motor,F.plan,sesiones);
    const marcas={...anteriores};
    const panel=document.createElement('div');
    panel.className='zg-avance';
    panel.innerHTML=`<div class="zg-barra"><i></i></div>
      <div class="zg-leyenda"><span>Recorrido</span><span>Pendiente</span></div>
      <div class="rt-row"><button class="btn btn-sec zg-ver">Ver zona</button>
      <button class="btn btn-sec zg-faltan">Ver pendientes</button></div>
      <div class="zg-lista" hidden></div>`;
    const lista=panel.querySelector('.zg-lista'),faltan=panel.querySelector('.zg-faltan');
    let libres=()=>{},n=0,ultimo=-1,resultado,seleccion=null;
    function resaltar(nombre){
      seleccion=nombre;
      const grupos=resultado?.pendientes.get(nombre)?.grupos||[];
      v.lineas('zona-seleccion',grupos,'fuerte',5,true);
      for(const b of lista.children)b.setAttribute('aria-pressed',String(b.dataset.calle===nombre));
    }
    function enfocar(coords){
      libres();v.encuadrar(coords);
    }
    function pendientes(){
      lista.replaceChildren();
      for(const [nombre,p] of [...resultado.pendientes].sort(([a],[b])=>a.localeCompare(b,'es'))){
        const b=document.createElement('button');b.className='btn btn-sec rt-item';
        b.textContent=nombre+' · '+ZonasGPS.distancia(p.metros);
        b.dataset.calle=nombre;
        b.onclick=()=>{enfocar(p.grupos.flat());resaltar(nombre)};
        lista.append(b);
      }
      resaltar(seleccion);
    }
    const ver=()=>enfocar(zona.vias.flatMap(c=>c.coords));
    panel.querySelector('.zg-ver').onclick=()=>{resaltar(null);ver()};
    faltan.onclick=()=>{
      lista.hidden=!lista.hidden;
      faltan.textContent=lista.hidden?'Ver pendientes':'Ocultar lista';
      if(!lista.hidden){pendientes();enfocar(resultado.faltan.flat());v.panel.scrollTop=lista.offsetTop-56}
      else{resaltar(null);v.panel.scrollTop=0}
    };
    function pintar(estado){
      const r=motor.resumen(estado);
      if(!revision&&r.hechas.length===ultimo)return;
      resultado=r;ultimo=r.hechas.length;
      dibujar(v,r);
      panel.querySelector('.zg-barra i').style.width=r.porcentaje+'%';
      faltan.hidden=!r.faltan.length;
      if(!lista.hidden)pendientes();
    }
    ver();
    function revisar(grupos){
      if(!panel.isConnected){
        const titulo=document.createElement('h3');
        titulo.textContent=zona.nombre+' · Acumulado del alumno';
        v.panel.prepend(titulo,panel);
      }
      pintar(motor.combinar({...anteriores},grupos));
    }
    function conducir(soltar){
      libres=soltar;
      v.d.classList.add('rt-zona');
      v.q('#rt-titulo').textContent='Zona GPS';
      v.q('#rt-sig').after(panel);
      panel.querySelector('.rt-row').prepend(v.q('#rt-centro'));
      v.q('#rt-centro').addEventListener('click',()=>resaltar(null));
      v.panel.append(v.q('#rt-pantalla'));
      pintar(marcas);
    }
    function actualizar(lecturas){
      if(lecturas.length<=n)return;
      let cambio=false;
      for(let i=Math.max(1,n);i<lecturas.length;i++){
        const a=lecturas[i-1],b=lecturas[i];
        if(!F.cortes?.some(t=>a[2]<t&&t<=b[2])&&motor.paso(a,b,marcas))cambio=true;
      }
      n=lecturas.length;
      if(cambio)pintar(marcas);
    }
    return {conducir,actualizar,revisar};
  }
  // En práctica libre solo se mantienen en memoria los motores de las zonas
  // próximas al coche. Reabrir la vista reconstruye el avance desde las lecturas.
  function libre(v,zonas,sesiones,F){
    const candidatas=zonas.map(z=>{
      let o=180,s=90,e=-180,n=-90;
      for(const via of z.datos.vias)for(const [x,y] of via.coords){
        o=Math.min(o,x);s=Math.min(s,y);e=Math.max(e,x);n=Math.max(n,y);
      }
      return {z,cerca:([x,y])=>x>=o-.001&&x<=e+.001&&y>=s-.001&&y<=n+.001};
    });
    let activa=null,ultimo=0;
    return lecturas=>{
      const pos=lecturas.at(-1);
      if(!pos||pos[3]>20)return '';
      let ganadora=null;
      for(const c of candidatas){
        if(!c.cerca(pos)){c.motor=null;continue}
        if(!c.motor){
          c.motor=ZonasGPS.seguimiento(c.z.datos);
          c.marcas=acumulado(c.motor,c.z.id,sesiones);
          c.antes=c.motor.resumen(c.marcas).metros;
          c.leidas=0;c.contacto=0;
        }
        for(let i=Math.max(1,c.leidas);i<lecturas.length;i++){
          const a=lecturas[i-1],b=lecturas[i];
          if(F.cortes?.some(t=>a[2]<t&&t<=b[2]))continue;
          c.motor.paso(a,b,c.marcas,()=>{c.contacto=b[2]});
        }
        c.leidas=lecturas.length;
        if(c.contacto&&pos[2]-c.contacto<15000&&(!ganadora||c.contacto>ganadora.contacto||
          c.contacto===ganadora.contacto&&c===activa))ganadora=c;
      }
      if(!ganadora){
        if(activa){limpiar(v);activa=null}
        return '';
      }
      if(activa!==ganadora||ultimo!==ganadora.contacto){
        if(activa!==ganadora)plano(v,ganadora.z.datos);
        activa=ganadora;ultimo=activa.contacto;
        const r=activa.motor.resumen(activa.marcas);
        dibujar(v,r);
        activa.texto=activa.z.datos.nombre+' · '+r.porcentaje+' % · +'+ZonasGPS.distancia(r.metros-activa.antes);
      }
      return activa.texto;
    };
  }
  return {importar,previa,mostrar,limpiar,crear,libre};
})();

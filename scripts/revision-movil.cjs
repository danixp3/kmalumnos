// Comprueba las pantallas nuevas con datos ficticios y sin servicios externos.
const {chromium}=require('playwright');
const fs=require('node:fs'),assert=require('node:assert/strict');
(async()=>{
  const navegador=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
  try{
    const p=await navegador.newPage({serviceWorkers:'block',reducedMotion:'reduce'});
    const fallos=[];
    p.on('pageerror',e=>fallos.push(e.message));
    await p.route('**/*',r=>{
      const u=new URL(r.request().url()),ruta=u.pathname;
      if(u.host!=='localhost')return r.abort();
      if(ruta.startsWith('/api/'))return r.fulfill({json:{practicas:[],reservas:[],ok:true}});
      if(ruta==='/rutas/movil.js')return r.fulfill({contentType:'text/javascript',body:fs.readFileSync('web-remote'+ruta,'utf8').replace(/[a-f0-9]{64}/,require('crypto').createHash('sha256').update('DOCENTE').digest('hex'))});
      return r.fulfill({path:'web-remote'+(ruta==='/'?'/index.html':ruta)});
    });
    await p.goto('http://localhost/');
    await p.evaluate(async()=>{
      const uid='11111111-1111-4111-8111-111111111111';
      localStorage.setItem('km_sesion',JSON.stringify({user:{id:uid},refresh_token:'prueba',access_token:'x.'+btoa(JSON.stringify({sub:uid}))+'.x',expires_at:Math.floor(Date.now()/1000)+3600}));
      ocultarAcceso();document.getElementById('app').hidden=false;document.getElementById('app').classList.add('on-app');
      S.perfil={id:1,nombre:'Docente'};
      S.profesores=[S.perfil];S.alumnos=[{id:1,nombre:'Lucía de la Torre Fernández',permiso:'B'}];
      S.vehiculos=[{id:1,nombre:'Coche de prácticas',matricula:'1234ABC',km_actual:120345}];
      await RutaMovil.comprobarPerfil();RutaMovil.alternar();cerrarHoja();document.getElementById('toast').hidden=true;
      S.examenes={lista:[{id:1,alumno:S.alumnos[0].nombre,permiso:'B',profesor_id:1,fecha:fechaLocal(),resultado:'pendiente',tipo:'circulacion'}],tab:'todos',limite:40};
      S.iniciar={alumno_id:1,vehiculo_id:1,tipo:'circulacion',km:'1203456',n_clases:3,clase_n:9};
      S.flujo={...S.iniciar,alumno_nombre:S.alumnos[0].nombre,matricula:'1234ABC',hora_inicio:'10:00',km_inicial:1203456,inicio_ms:Date.now()-6200000,local:true,zonas:[],trabajado:[],duracion_min:135,gpsId:'ficticia',sinGps:true};
      await document.fonts.ready;
    });
    for(const [width,height,tema] of [[320,568,'claro'],[390,844,'oscuro'],[667,375,'negro'],[1024,768,'claro']]){
      await p.setViewportSize({width,height});
      for(const vista of ['examenes','iniciar','curso','pausa','perfil']){
        await p.evaluate(({vista,tema})=>{
          cerrarHoja();document.documentElement.dataset.tema=tema;
          S.flujo.pausada_ms=vista==='pausa'?Date.now():null;
          if(vista==='perfil'){go('hoy');menuPerfil();document.querySelector('[aria-label="Mostrar rutas y mapas"]').scrollIntoView({block:'center'})}
          else go(vista==='pausa'?'curso':vista);
        },{vista,tema});
        await p.waitForTimeout(140);
        const problemas=await p.evaluate(()=>{
          const nodos=document.querySelectorAll('.vista.on, .vista.on :is(.crono,.odo,.card,.mini,.marcas-cab,.fila,.seg3),.hoja-scroll,.barra-fija,.acciones-curso,.vista.on button');
          return [...nodos].filter(n=>n.clientWidth&&n.scrollWidth>n.clientWidth+2).map(n=>n.className+' '+(n.scrollWidth-n.clientWidth));
        });
        if(problemas.length)fallos.push([width,vista,...problemas]);
        if(process.env.CAPTURA_RUTAS)await p.screenshot({path:process.env.CAPTURA_RUTAS+vista+width+'.png'});
      }
    }
    assert.deepEqual(fallos,[]);
    console.log('WEB MÓVIL OK · 20 comprobaciones');
  }finally{await navegador.close()}
})().catch(e=>{console.error(e);process.exitCode=1});

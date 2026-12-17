// Electron con datos ficticios. El único servicio autorizado es el de mapas de este ordenador.
const {app,BrowserWindow,session}=require('electron');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {setTimeout:esperar}=require('node:timers/promises');
const raiz=fs.mkdtempSync(path.join(os.tmpdir(),'aulamovil-rutas-ui-'));
app.setPath('appData',raiz);
app.setPath('userData',raiz);
const sync=require('../sync');
for(const k of ['sync','pushAll','startAutoSync','stopAutoSync','sondearAhora','intercambioRutas'])sync[k]=async()=>null;
app.whenReady().then(()=>{
 session.defaultSession.webRequest.onBeforeRequest({urls:['https://*/*','http://*/*']},({url},cb)=>cb({cancel:!url.startsWith('http://127.0.0.1:7070/')}));
});
const fallos=[];
async function prueba(){
 await app.whenReady();
 await esperar(2600);
 const win=BrowserWindow.getAllWindows().find(w=>w.webContents.getURL().includes('index.html'));
 if(!win)throw Error('Falta la ventana');
 const ev=js=>win.webContents.executeJavaScript(js);
 win.webContents.on('console-message',(_event,n,m)=>{if(n>=3)fallos.push(m.slice(0,120))});
 await ev(`(async()=>{
   try{cerrarTutorial(false)}catch{}
   await abrirRutas();
   if(!document.querySelector('.rt[open]'))throw Error('No se abrió el editor');
   const vias=await window.api.callesZona([-7.87,42.334,-7.86,42.34]);
   if(!vias.length||!vias.every(c=>c.coords.length>1))throw Error('Falta el índice de zonas');
   console.log('Tramos de calles',vias.length);
   const lienzo=document.querySelector('.rt-lienzo canvas');
   const rect=lienzo.getBoundingClientRect();
   for(const [x,y] of [[.33,.4],[.65,.6]]){
     const props={bubbles:true,clientX:rect.left+x*rect.width,clientY:rect.top+y*rect.height};
     for(const accion of ['mousedown','mouseup','click'])lienzo.dispatchEvent(new MouseEvent(accion,props));
   }
   const r=await MapaRuta.calcular([{coords:[[-7.865,42.339]]},{coords:[[-7.859,42.332]]}]);
   if(!r.giros.length||!r.km)throw Error('Falta el recorrido real');
   return r.km;
 })()`).then(km=>console.log('Ruta real',km));
 for(const [width,height,tema] of [[920,620,'claro'],[1366,768,'oscuro'],[1180,740,'negro']]){
   win.setContentSize(width,height);
   await ev('document.body.dataset.theme='+JSON.stringify(tema));
   await esperar(1550);
   const resultado=await ev(`(()=>{
     const d=document.querySelector('dialog.rt'),p=d.querySelector('.rt-panel'),map=d.querySelector('canvas');
     return [p.scrollWidth-p.clientWidth,d.scrollWidth-d.clientWidth,map?.clientWidth||0,d.querySelector('.rt-aviso').innerText];
   })()`);
   if(resultado[0]>1||resultado[1]>1||resultado[2]<300||resultado[3])throw Error(tema+JSON.stringify(resultado));
   fs.writeFileSync(path.join(os.tmpdir(),'rt-pc-'+tema+'.png'),(await win.webContents.capturePage()).toPNG());
 }
 if(fallos.length)throw Error(fallos.join(' / '));
 console.log('ESCRITORIO RUTAS OK');
}
require('../main.js');
app.setPath('userData',raiz);
prueba().then(()=>app.exit(0),e=>{console.error(e.message);app.exit(1)});
setTimeout(()=>app.exit(2),45000);

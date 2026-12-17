// Sonda de solo lectura con la sesión normal de la app. Sin mostrar usuarios ni contenido.
const {app,BrowserWindow}=require('electron');
const sync=require('../sync');
for(const f of ['sync','startAutoSync','sondearAhora','pushAll'])sync[f]=async()=>null;
require('../db').etiquetarImportacionesAnteriores=()=>{};
BrowserWindow.prototype.loadFile=async()=>{};
require('../main.js');
app.whenReady().then(async()=>{
  const uid=sync.getLocalEmpresaOwner()?.empresaId;
  if(!uid||!sync.hasCredentials())throw Error('Cuenta no vinculada');
  const op={tipo:'listar',prefijo:'gps.p.'+'0'.repeat(64)+'.',desde:0};
  const r=await sync.intercambioZonas(uid,op);
  if(!Array.isArray(r))throw Error('Sesión no disponible');
  console.log('Consulta real de progreso con cuenta de escritorio OK');
  app.exit(0);
}).catch(e=>{console.error(e.message);app.exit(1)});
setTimeout(()=>app.exit(2),15000);

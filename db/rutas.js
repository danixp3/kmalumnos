// La aplicación conserva su base actual. Los trazados viajan aparte de las clases y firmas.
function instalarRutas(ipc,sync) {
  const cuenta=()=>sync.getLocalEmpresaOwner()?.empresaId||sync.getEmpresaId()||'local';
  ipc.handle('cuenta-rutas',()=>cuenta());
  ipc.handle('calles-zona',(_,limites)=>callesZona(limites));
  ipc.handle('sync-zonas',(_,uid,op)=>uid===cuenta()&&uid!=='local'&&op?sync.intercambioZonas(uid,op):null);
  ipc.handle('sync-rutas',async (_,uid,cursor,filas)=>{
    if(!Number.isSafeInteger(cursor)||cursor<0||!Array.isArray(filas)||filas.length>10||uid==='local'||uid!==cuenta())return null;
    return sync.intercambioRutas(uid,cursor,filas);
  });
}
function callesZona(b,archivo=process.env.AULA_INDICE_ZONAS||'D:\\AulaMovilMapas\\zonas.sqlite'){
  if(!Array.isArray(b)||b.length!==4||!b.every(Number.isFinite))throw Error('Límites incorrectos');
  const [o,s,e,n]=b;
  if(o>=e||s>=n||o< -180||e>180||s< -85||n>85||e-o>.09||n-s>.07)throw Error('Delimita un terreno más pequeño');
  if(!require('node:fs').existsSync(archivo))throw Error('Falta el índice de calles zonas.sqlite en el equipo');
  const db=new (require('node:sqlite').DatabaseSync)(archivo,{readOnly:true});
  try{
    const filas=db.prepare('SELECT v.id,nombre,puntos FROM cajas c JOIN vias v ON v.id=c.id WHERE x2>=? AND x1<=? AND y2>=? AND y1<=? LIMIT 3001').all(o,e,s,n);
    if(filas.length>3000)throw Error('Hay demasiadas calles. Divide el terreno en partes.');
    return filas.map(({id,nombre,puntos})=>({id,nombre,coords:JSON.parse(puntos)}));
  }finally{db.close()}
}
module.exports={instalarRutas,callesZona};

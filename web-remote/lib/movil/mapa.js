// Descarga manual de OpenFreeMap. El navegador no puede fijar el User-Agent.
// Cada petición contiene como máximo cuatro celdas, nunca trazados ni fichas.
import { getSupabase, requireAuth, setCorsHeaders } from '../../api/_utils.js';

const origen = 'https://tiles.openfreemap.org/planet/';
const opciones = () => ({
  headers: { 'User-Agent': 'AulaMovil-Mapas/1.0 (+https://aulamovil.vercel.app)' },
  signal: AbortSignal.timeout(10000), redirect: 'error'
});
const edicionValida = s => typeof s === 'string' && /^\d{8}_\d{6}_[a-z]{2,8}$/.test(s);
function valida(k) {
  if (typeof k !== 'string' || !/^(8|9|1[0-4])\/\d{1,5}\/\d{1,5}$/.test(k)) return false;
  const [z,x,y] = k.split('/').map(Number);
  return x < 2**z && y < 2**z;
}

async function ultima() {
  const res = await fetch(origen+'latest', opciones());
  if (!res.ok) throw Error();
  const url = (await res.json()).tiles[0];
  const edicion = url.split('/')[4];
  if (!edicionValida(edicion) || url !== origen+edicion+'/{z}/{x}/{y}.pbf') throw Error();
  return edicion;
}

async function tesela(edicion, clave) {
  const res = await fetch(origen+edicion+'/'+clave+'.pbf', opciones());
  if (res.status === 204) return Buffer.alloc(0);
  if (!res.ok || !res.headers.get('content-type')?.startsWith('application/vnd.mapbox-vector-tile')) throw Error();
  const bytes = Buffer.from(await res.arrayBuffer());
  // El mensaje Tile contiene una secuencia de capas (campo 3, con longitud).
  for (let i=0; i<bytes.length;) {
    if (bytes[i++] !== 26) throw Error();
    let n=0, bits=0, b;
    do {
      if (i>=bytes.length || bits>28) throw Error();
      b=bytes[i++]; n+=(b&127)*2**bits; bits+=7;
    } while (b&128);
    if (!n || i+n>bytes.length) throw Error();
    i+=n;
  }
  return bytes;
}

export default async function mapa(req,res) {
  setCorsHeaders(req,res);
  if (req.method==='OPTIONS') return res.status(200).end();
  if (req.method!=='POST') return res.status(405).json({error:'Método no permitido'});
  const auth=requireAuth(req,res);
  if (!auth) return;
  const {claves,edicion}=req.body||{};
  if (!Array.isArray(claves) || !claves.length || claves.length>4 || !claves.every(valida)
      || (edicion!==undefined && !edicionValida(edicion))) return res.status(400).json({error:'Zona no válida'});
  try {
    // Aquí no se consulta PostgREST, así que hay que verificar la firma antes de salir.
    const {data,error}=await getSupabase(auth.token).auth.getUser(auth.token);
    if (error || data?.user?.id!==auth.empresaId) return res.status(401).json({error:'Sesión caducada'});
    const version=edicion||await ultima();
    const partes=await Promise.all(claves.map(k=>tesela(version,k)));
    const cabecera=Buffer.alloc(4*partes.length);
    partes.forEach((p,i)=>cabecera.writeUInt32LE(p.length,4*i));
    if (partes.reduce((s,p)=>s+p.length,0)>4200000) return res.status(413).json({error:'Zona demasiado densa'});
    res.setHeader('Content-Type','application/octet-stream');
    res.setHeader('X-Edicion',version);
    return res.status(200).end(Buffer.concat([cabecera,...partes]));
  } catch {
    return res.status(503).json({error:'Cartografía no disponible'});
  }
}

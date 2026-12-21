"""Generar índice de edición móvil y referencias de barrios de los dos núcleos.
python mapas/barrios.py zonas.sqlite web-remote/rutas/calles-barrios.bin
Datos © OpenStreetMap contributors (ODbL), mismo extracto que indexar-zonas.py.
"""
import gzip
import json
import sqlite3
import sys
from pathlib import Path

db = sqlite3.connect(Path(sys.argv[1]).resolve().as_uri() + '?mode=ro', uri=True)
cajas = [(-7.922, 42.293, -7.798, 42.391), (-7.764, 42.033, -7.683, 42.094)]
datos = []
for o, s, e, n in cajas:
    filas = db.execute("""SELECT v.id,nombre,puntos FROM cajas c JOIN vias v ON v.id=c.id
                        WHERE x2>=? AND x1<=? AND y2>=? AND y1<=? ORDER BY v.id""", (o,e,s,n))
    datos.append([[o,s,e,n], [[i,nombre,json.loads(ps)] for i,nombre,ps in filas]])
Path(sys.argv[2]).write_bytes(gzip.compress(json.dumps(datos, ensure_ascii=False, separators=(',',':')).encode(), mtime=0))

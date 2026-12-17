"""Índice independiente para zonas GPS. Usa el mismo extracto OSM que el mapa."""
import json
import sqlite3
import sys
from collections import Counter
from pathlib import Path
import osmium

origen, destino = map(Path, sys.argv[1:])
if destino.exists():
    raise SystemExit('Elige un nombre nuevo para el índice.')
tipos = {'motorway', 'trunk', 'primary', 'secondary', 'tertiary', 'residential',
         'unclassified', 'living_street', 'road', 'service'}
usos = Counter()


def apta(t):
    if t.get('highway', '').removesuffix('_link') not in tipos or t.get('area') == 'yes':
        return False
    if t.get('service') in ('driveway', 'parking_aisle', 'emergency_access', 'drive-through'):
        return False
    for clave in ('motorcar', 'motor_vehicle', 'vehicle', 'access'):
        if clave in t:
            return t[clave] in ('yes', 'permissive', 'designated')
    return True


class Cruces(osmium.SimpleHandler):
    def way(self, w):
        if apta(w.tags):
            usos.update(n.ref for n in w.nodes)


class Tramos(osmium.SimpleHandler):
    def way(self, w):
        if not apta(w.tags):
            return
        nombre = w.tags.get('name') or w.tags.get('ref', '')
        puntos = []
        for i, n in enumerate(w.nodes):
            if not n.location.valid():
                puntos = []
                continue
            puntos.append((n.lon, n.lat))
            if len(puntos) >= 2 and (usos[n.ref] > 1 or i == len(w.nodes)-1):
                x, y = zip(*puntos)
                fila = db.execute('insert into vias(nombre,puntos) values(?,?)',
                                  (nombre[:120], json.dumps(puntos, separators=(',', ':'))))
                db.execute('insert into cajas values(?,?,?,?,?)',
                           (fila.lastrowid, min(x), max(x), min(y), max(y)))
                puntos = puntos[-1:]


Cruces().apply_file(str(origen))
db = sqlite3.connect(destino)
db.executescript('''create virtual table cajas using rtree(id,x1,x2,y1,y2);
create table vias(id integer primary key,nombre text,puntos text);''')
with db:
    Tramos().apply_file(str(origen), locations=True, idx='sparse_mem_array')
print(db.execute('select count(*) from vias').fetchone()[0], 'tramos')
db.close()

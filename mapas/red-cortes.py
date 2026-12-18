"""Red viaria pública para reconstruir cortes sin enviar posiciones a un servidor.
© OpenStreetMap contributors · ODbL · extracto de Geofabrik. Python con osmium y shapely.
python mapas/red-cortes.py zona.osm.pbf web-remote/rutas/red-ourense.bin
"""
import collections
import gzip
import hashlib
import json
import sys

import osmium
from shapely import LineString

LIMITES = [-7.956, 42.021, -7.655, 42.409]
velocidades = dict(motorway=105, trunk=85, primary=65, secondary=55, tertiary=45,
                   residential=30, unclassified=35, living_street=15, service=15, road=25)
vias, giros = [], []
usos = collections.Counter()


class Red(osmium.SimpleHandler):
    def way(self, w):
        tipo = w.tags.get('highway', '')
        clase = tipo.removesuffix('_link')
        if clase not in velocidades or len(w.nodes) < 2:
            return
        acceso = next((w.tags[k] for k in ('motorcar', 'motor_vehicle', 'vehicle', 'access') if k in w.tags), '')
        if acceso in ('no', 'private', 'agricultural', 'forestry', 'customers', 'delivery') or w.tags.get('service') in ('driveway', 'parking_aisle'):
            return
        p = w.nodes[0].location
        if not p.valid() or not (-8.1 < p.lon < -7.5 and 41.9 < p.lat < 42.55):
            return
        nodos = [(n.ref, round(n.lon * 1e6), round(n.lat * 1e6)) for n in w.nodes if n.location.valid()]
        if not any(LIMITES[0] <= x / 1e6 <= LIMITES[2] and LIMITES[1] <= y / 1e6 <= LIMITES[3] for _, x, y in nodos):
            return
        sentido = w.tags.get('oneway')
        if sentido == '-1':
            nodos.reverse()
        unico = sentido in ('yes', 'true', '1', '-1') or (not sentido and (
            tipo == 'motorway' or w.tags.get('junction') == 'roundabout'))
        velocidad = 40 if tipo.endswith('_link') else velocidades[clase]
        limite = w.tags.get('maxspeed', '')
        if limite.isdigit():
            velocidad = max(10, min(velocidad, int(limite)))
        usos.update(n for n, _, _ in nodos)
        vias.append((w.id, unico, velocidad, nodos))

    def relation(self, r):
        if r.tags.get('type') != 'restriction':
            return
        tipo = r.tags.get('restriction', '')
        if not tipo.startswith(('only_', 'no_')):
            return
        partes = {m.role: m.ref for m in r.members if (m.role == 'via') == (m.type == 'n')}
        if all(k in partes for k in ('from', 'to', 'via')) and partes['from'] != partes['to']:
            giros.append((partes['from'], partes['via'], partes['to'], tipo.startswith('only_')))


Red().apply_file(sys.argv[1], locations=True, idx='sparse_mem_array')
ids, puntos, calles, tramos = {}, [], {}, []
for via, unico, velocidad, nodos in vias:
    calles[via] = len(calles)
    inicio = 0
    for i in range(1, len(nodos)):
        if usos[nodos[i][0]] < 2 and i < len(nodos) - 1:
            continue
        parte = nodos[inicio:i+1]
        inicio = i
        # Conservar los nodos compartidos. Dos vías a distinta altura siguen separadas.
        linea = LineString([(x, y) for _, x, y in parte]).simplify(2)
        conservar = set(linea.coords)
        cadena = []
        for n, x, y in parte:
            if (x, y) not in conservar:
                continue
            if n not in ids:
                ids[n] = len(puntos)
                puntos.append([x, y])
            cadena.append(ids[n])
        tramos.append([calles[via], int(unico), velocidad, cadena])
restricciones = [[calles[a], ids[b], calles[c], int(solo)] for a, b, c, solo in giros
                 if a in calles and b in ids and c in calles]
datos = dict(b=LIMITES, puntos=puntos, vias=tramos, giros=restricciones,
             fuente='© OpenStreetMap contributors · ODbL · Geofabrik')
archivo = gzip.compress(json.dumps(datos, separators=(',', ':')).encode(), mtime=0)
with open(sys.argv[2], 'wb') as f:
    f.write(archivo)
print(len(puntos), len(tramos), len(restricciones), len(archivo), hashlib.sha256(archivo).hexdigest())

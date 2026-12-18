"""Construir el mapa local con zona.osm.pbf de Geofabrik (© OpenStreetMap, ODbL).
Dependencias de preparación: osmium, shapely 2, mercantile y mapbox-vector-tile 2.
Uso: python mapas/trayecto.py zona.osm.pbf web-remote/mapas/xinzo-ourense.bin
"""
import collections
import hashlib
import json
import struct
import sys

import mercantile
import osmium
from mapbox_vector_tile import encode
from shapely import STRtree, box, LineString, Point, Polygon

LIMITES = (-7.956, 42.021, -7.655, 42.409)
ZONA = box(*LIMITES)
geometrias, atributos, carreteras = [], [], []


def agregar(g, capa, props, zoom):
    geometrias.append(g)
    atributos.append((capa, {k: v for k, v in props.items() if v}, zoom))


class Red(osmium.SimpleHandler):
    def node(self, n):
        if 'place' not in n.tags or not n.tags.get('name'):
            return
        p = Point(n.location.lon, n.location.lat)
        if ZONA.contains(p):
            z = {'city': 8, 'town': 8, 'village': 11, 'hamlet': 13, 'suburb': 13}.get(n.tags['place'])
            if z:
                agregar(p, 'place', {'name': n.tags['name']}, z)

    def way(self, w):
        h = w.tags.get('highway')
        rio = w.tags.get('waterway') in ('river', 'stream')
        superficie = (w.tags.get('landuse') in ('forest', 'recreation_ground') or
                      w.tags.get('natural') in ('water', 'wood') or w.tags.get('leisure') == 'park')
        if not superficie and not rio and h not in ('motorway', 'trunk', 'primary', 'secondary', 'tertiary',
                                 'motorway_link', 'trunk_link', 'primary_link', 'secondary_link',
                                 'tertiary_link', 'unclassified', 'residential', 'living_street',
                                 'service', 'road', 'pedestrian'):
            return
        if len(w.nodes) < 2:
            return
        a = w.nodes[0].location
        if not a.valid() or not (-8.1 < a.lon < -7.5 and 41.9 < a.lat < 42.55):
            return
        coords = [(n.lon, n.lat) for n in w.nodes if n.location.valid()]
        if len(coords) < 2:
            return
        g = LineString(coords)
        if not g.intersects(ZONA):
            return
        if superficie and len(coords) >= 4 and coords[0] == coords[-1]:
            poligono = Polygon(coords)
            if poligono.is_valid:
                z = 9 if poligono.area > .00004 else 11 if poligono.area > .000002 else 13
                agregar(poligono, 'water' if w.tags.get('natural') == 'water' else 'landcover', {}, z)
            return
        if rio:
            agregar(g, 'waterway', {}, 8 if w.tags['waterway'] == 'river' else 13)
            return
        if superficie:
            return
        ref = w.tags.get('ref', '')
        clase = h.split('_')[0]
        z = {'motorway': 8, 'trunk': 8, 'primary': 8, 'secondary': 8, 'tertiary': 9, 'unclassified': 10,
             'service': 14, 'pedestrian': 14}.get(clase, 12)
        if h.endswith('_link'):
            z = max(11, z)
        agregar(g, 'transportation', {'class': clase, 'ref': ref, 'name': w.tags.get('name')}, z)
        tipo = ('enlace' if h == 'motorway_link' else 'autovia' if h == 'motorway' and 'A-52' in ref
                else 'nacional' if 'N-525' in ref else None)
        if tipo:
            carreteras.append([tipo, [[round(x, 6), round(y, 6)] for x, y in g.simplify(.000015).coords]])


Red().apply_file(sys.argv[1], locations=True, idx='sparse_mem_array')
print(len(atributos), collections.Counter(c[0] for c in carreteras), flush=True)
indice = STRtree(geometrias)
fragmentos = []
for t in mercantile.tiles(*LIMITES, zooms=range(8, 15)):
    oeste, sur, este, norte = mercantile.bounds(t)
    borde = (este - oeste) / 64
    zona = box(oeste - borde, sur - borde, este + borde, norte + borde).intersection(ZONA)
    capas = collections.defaultdict(list)
    for i in sorted(indice.query(zona)):
        capa, props, z = atributos[i]
        if z > t.z:
            continue
        parte = geometrias[i].intersection(zona)
        if parte.is_empty or parte.geom_type not in ('LineString', 'MultiLineString', 'Point', 'Polygon', 'MultiPolygon'):
            continue
        if capa in ('water', 'landcover') and parte.geom_type not in ('Polygon', 'MultiPolygon'):
            continue
        pieza = parte.simplify((este - oeste) / (1800 if capa in ('water', 'landcover') else 3000))
        capas[capa].append({'geometry': pieza, 'properties': {'class': props['class']} if 'class' in props else props})
        if capa == 'transportation' and t.z >= 12 and (props.get('name') or props.get('ref')):
            capas['transportation_name'].append({'geometry': pieza, 'properties': {'name': props.get('name') or props['ref']}})
    if capas:
        datos = encode([{'name': k, 'features': v} for k, v in capas.items()],
                       default_options={'quantize_bounds': (oeste, sur, este, norte)})
        fragmentos.append((f'{t.z}/{t.x}/{t.y}', datos))
meta = dict(b=LIMITES, red=carreteras, piezas=[[k, len(d)] for k, d in fragmentos],
            fuente='© OpenStreetMap contributors · ODbL · Geofabrik')
cabecera = json.dumps(meta, separators=(',', ':')).encode()
contenido = struct.pack('<I', len(cabecera)) + cabecera + b''.join(d for k, d in fragmentos)
with open(sys.argv[2], 'wb') as f:
    f.write(contenido)
print(len(fragmentos), len(contenido), hashlib.sha256(contenido).hexdigest())

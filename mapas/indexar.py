"""Genera una base de cartografía de calles para uso local en Windows."""
import osmium, sqlite3, json, math, sys
db=sqlite3.connect('calles.sqlite')
db.executescript('''create virtual table cajas using rtree(id,x1,x2,y1,y2);
create table vias(id integer primary key,nivel integer,nombre text,puntos text);''')
niveles={'motorway':1,'trunk':1,'primary':2,'secondary':3,'tertiary':4,'unclassified':5,'residential':5,'living_street':5,'service':6,'pedestrian':6,'track':7,'path':7}
class Calles(osmium.SimpleHandler):
 def way(self,w):
  tipo=w.tags.get('highway','').replace('_link','')
  nivel=niveles.get(tipo)
  if not nivel and w.tags.get('waterway')=='river':nivel=0
  if nivel is None:return
  pts=[(round((n.lon+180)/360*2**24),round((1-math.asinh(math.tan(math.radians(n.lat)))/math.pi)/2*2**24)) for n in w.nodes if n.location.valid()]
  if len(pts)<2:return
  x,y=zip(*pts)
  db.execute('insert into cajas values(?,?,?,?,?)',(w.id,min(x),max(x),min(y),max(y)))
  db.execute('insert into vias values(?,?,?,?)',(w.id,nivel,w.tags.get('name') or w.tags.get('ref',''),json.dumps(pts)))
Calles().apply_file(sys.argv[1],locations=True,idx='sparse_mem_array')
db.commit()
print(db.execute('select count(*) from vias').fetchone())

"""Servidor local de mapas de AulaMovil. No guarda las peticiones."""
import io,json,sqlite3,re,math,urllib.request,os
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from PIL import Image,ImageDraw,ImageFont
from functools import lru_cache
from contextlib import closing
from pathlib import Path
os.chdir(Path(__file__).parent)
def vias(x,y,xx,yy,n):
 with closing(sqlite3.connect('file:calles.sqlite?mode=ro',uri=True)) as db:
  return [(t,s,json.loads(p)) for t,s,p in db.execute('select nivel,nombre,puntos from cajas c join vias v on c.id=v.id where x2>=? and x1<=? and y2>=? and y1<=? and nivel<=? order by nivel desc',(x,xx,y,yy,n))]
@lru_cache(maxsize=600)
def tile(z,x,y):
 escala=2**(16-z)
 a,b=x*256*escala,y*256*escala
 m=escala*40
 rows=vias(a-m,b-m,a+256*escala+m,b+256*escala+m,min(7,max(1,z-8)))
 im=Image.new('RGB',(512,512),'#e9e9df')
 d=ImageDraw.Draw(im)
 textos=[]
 for nivel,nombre,p in rows:
  pts=[(int(2*(u-a)/escala),int(2*(v-b)/escala)) for u,v in p]
  w=max(2,int((10-nivel)*2**((z-13)/3)))
  if nivel:d.line(pts,fill='#cacac1',width=w+2,joint='curve')
  d.line(pts,fill='#91c9ef' if not nivel else '#ffd076' if nivel<4 else '#ffffff',width=w,joint='curve')
  if nombre and nivel<=z-9:textos.append((nombre,pts[len(pts)//2]))
 f=ImageFont.truetype('C:/Windows/Fonts/arial.ttf',21)
 vistos=set();cajas=[]
 for nombre,(u,v) in reversed(textos):
  if nombre in vistos or not 0<v<512 or not 0<u<512:continue
  l=d.textlength(nombre,font=f)/2
  # Reservar el halo entero para no cortar nombres en los bordes.
  if l>245:continue
  ux=min(506-l,max(6+l,u));vy=min(493,max(19,v))
  if abs(ux-u)>34 or abs(vy-v)>16:continue
  u,v=ux,vy
  if any(abs(u-x)<l+w+20 and abs(v-y)<42 for x,y,w in cajas):continue
  d.text((u,v),nombre,fill='#333942',anchor='mm',font=f,stroke_width=3,stroke_fill='#ffffff')
  cajas.append((u,v,l));vistos.add(nombre)
 buf=io.BytesIO();im.resize((256,256),Image.Resampling.LANCZOS).save(buf,'PNG')
 return buf.getvalue()
def ruta(coords):
 req=urllib.request.Request('http://127.0.0.1:8989/route',data=json.dumps(dict(points=coords,profile='car',locale='es',points_encoded=False)).encode(),headers={'Content-Type':'application/json'})
 with urllib.request.urlopen(req,timeout=14) as r:p=json.load(r)['paths'][0]
 return {'trip':{'summary':{'length':p['distance']/1000,'time':p['time']/1000},'legs':[{'coords':p['points']['coordinates'],'maneuvers':[{'begin_shape_index':g['interval'][0],'instruction':g['text'],'street_names':[g.get('street_name','')]} for g in p['instructions']]}]}}
def calles(coords):
 nombres=set()
 for lon,lat in coords:
  a=(lon+180)/360*2**24;b=(1-math.asinh(math.tan(math.radians(lat)))/math.pi)/2*2**24
  mejor=10;nombre=''
  for _,s,pts in vias(a-10,b-10,a+10,b+10,6):
   for (x,y),(xx,yy) in zip(pts,pts[1:]):
    dx,dy=xx-x,yy-y
    t=max(0,min(1,((a-x)*dx+(b-y)*dy)/(dx*dx+dy*dy or 1)))
    dist=math.hypot(a-x-t*dx,b-y-t*dy)
    if dist<mejor:mejor,nombre=dist,s
  if nombre:nombres.add(nombre)
 return {'edges':[{'names':sorted(nombres)}]}
class Peticion(BaseHTTPRequestHandler):
 def log_message(self,*a):pass
 def salida(self,data=b'',tipo='application/json',estado=200):
  self.send_response(estado)
  self.send_header('Content-Type',tipo)
  self.send_header('Content-Length',str(len(data)))
  self.send_header('Access-Control-Allow-Origin','null')
  self.send_header('Access-Control-Allow-Headers','Content-Type')
  self.send_header('Access-Control-Allow-Methods','GET,POST,OPTIONS')
  self.end_headers();self.wfile.write(data)
 def do_OPTIONS(self):self.salida()
 def do_GET(self):
  t=re.fullmatch(r'/tiles/(\d{1,2})/(\d{1,6})/(\d{1,6})\.png',self.path)
  if t and 8<=int(t[1])<=16 and max(int(t[2]),int(t[3]))<2**int(t[1]):self.salida(tile(*map(int,t.groups())),'image/png')
  else:self.salida(estado=404)
 def do_POST(self):
  try:
   n=int(self.headers['Content-Length'])
   if not 0<n<200000 or self.path not in ('/route','/trace_attributes'):raise ValueError()
   es=self.path=='/route'
   puntos=json.loads(self.rfile.read(n))['locations' if es else 'shape']
   coords=[[float(p['lon']),float(p['lat'])] for p in puntos]
   if not 2<=len(coords)<=(64 if es else 500):raise ValueError()
   if not all(-180<=lon<=180 and -85<=lat<=85 for lon,lat in coords):raise ValueError()
   self.salida(json.dumps((ruta if es else calles)(coords)).encode())
  except urllib.error.HTTPError as e:self.salida(estado=422 if e.code==400 else 503)
  except (urllib.error.URLError,TimeoutError):self.salida(estado=503)
  except Exception:self.salida(estado=422)
if __name__=='__main__':
 ThreadingHTTPServer(('127.0.0.1',7070),Peticion).serve_forever()

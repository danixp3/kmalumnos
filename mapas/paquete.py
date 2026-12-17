"""Genera un mapa autocontenido del casco urbano a partir del índice local."""
from local import tile
import math, json, time, struct
from pathlib import Path

def xy(lon,lat,z):
 n=2**z
 return (math.floor((lon+180)/360*n),math.floor((1-math.asinh(math.tan(math.radians(lat)))/math.pi)/2*n))

def paquete(nombre,b,destino):
 datos=[]
 for z in range(8,17):
  x0,y0=xy(b[0],b[3],z)
  x1,y1=xy(b[2],b[1],z)
  for x in range(x0,x1+1):
   for y in range(y0,y1+1):
    datos.append(tile(z,x,y))
 area=dict(nombre=nombre,b=b,fecha=int(time.time()*1000))
 cab=json.dumps(dict(area=area,longitudes=list(map(len,datos))),separators=(',',':')).encode()
 with Path(destino).open('xb') as salida:
  salida.write(struct.pack('<I',len(cab)))
  salida.write(cab)
  salida.writelines(datos)
 print(destino,len(datos),sum(map(len,datos)))

if __name__=='__main__':
 paquete('Ourense ciudad',[-7.909,42.304,-7.819,42.372],'Ourense-'+time.strftime('%Y%m%d-%H%M%S')+'.aulamapa')

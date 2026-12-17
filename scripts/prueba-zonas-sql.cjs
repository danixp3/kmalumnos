// Ejecutar con @electric-sql/pglite en NODE_PATH. Base en memoria y cuentas inventadas.
const {PGlite}=require('@electric-sql/pglite');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {createHash}=require('node:crypto');
(async()=>{
 const db=new PGlite(),a='11111111-1111-4111-8111-111111111111',b='22222222-2222-4222-8222-222222222222';
 await db.exec(`create role authenticated;create role anon;
 create schema auth;create schema cron;
 create function auth.uid() returns uuid language sql as $$select current_setting('app.uid')::uuid$$;
 create function public.empresa_actual() returns uuid language sql as $$select auth.uid()$$;
 create function public.rol_actual() returns text language sql as $$select current_setting('app.rol')$$;
 grant usage on schema auth to authenticated;
 create table public.alumnos(id integer primary key,empresa_id uuid,estado text,fecha_fin date,nombre text,deleted boolean default false);
 create function cron.schedule(text,text,text) returns text language sql as $$select $3$$;`);
 await db.exec(fs.readFileSync('migraciones/2026-12-17_zonas_gps.sql','utf8'));
 await db.exec(`insert into alumnos(id,empresa_id,estado) values(1,'${a}','activo'),(2,'${b}','activo'),(3,'${a}','activo');
 set role authenticated;set app.uid='${a}';set app.rol='jefe'`);
 const clave=id=>'gps.p.'+createHash('sha256').update(a+':alumno:'+id).digest('hex')+'.'+b;
 const progreso=(id,valor={plan:'a'.repeat(64),marcas:{1:31}})=>`insert into zonas_gps(empresa_id,clave,alumno_id,valor) values
 ('${a}','${clave(id)}',${id},'${JSON.stringify(valor)}')
 on conflict(empresa_id,clave) do update set empresa_id=excluded.empresa_id,clave=excluded.clave,alumno_id=excluded.alumno_id,valor=excluded.valor;`;
 const zona=`insert into zonas_gps(empresa_id,clave,valor,updated_at) values
 ('${a}','gps.z.${a}','{"version":1,"tipo":"zonaGPS","nombre":"Prueba","vias":[{"nombre":"Calle","coords":[[1,1],[1,2]]}],"entorno":[]}',now())
 on conflict(empresa_id,clave) do update set empresa_id=excluded.empresa_id,clave=excluded.clave,valor=excluded.valor,updated_at=excluded.updated_at;`;
 const leer=async()=> (await db.query('select * from zonas_gps order by alumno_id')).rows;
 await db.exec(zona+zona);
 await db.exec("set app.rol='empleado'");
 await assert.rejects(db.exec(zona),/row-level security/);
 await db.exec(progreso(1)+progreso(1)+progreso(3));
 await assert.rejects(db.exec(progreso(2)),/Ficha no disponible/);
 await assert.rejects(db.exec(progreso(1,{tramos:[1]})),/cobertura/);
 await assert.rejects(db.exec(progreso(1,{plan:'a'.repeat(64),marcas:{1:32}})),/cobertura/);
 assert.equal((await leer()).length,3);
 await db.exec("set app.uid='"+b+"'");
 assert.equal((await leer()).length,0);
 await assert.rejects(db.exec(progreso(1)),/row-level security/);
 await db.exec('reset role; set role anon');
 await assert.rejects(leer(),/permission denied/);
 await db.exec("reset role; set app.uid='"+a+"'; update alumnos set estado='apto',fecha_fin=current_date where id=3");
 assert.ok((await leer())[1].vence);
 await db.exec("update alumnos set nombre='Alumno anonimizado 1' where id=1;update alumnos set fecha_fin=current_date-220 where id=3");
 await db.exec(progreso(1));
 assert.deepEqual((await leer()).slice(0,2).map(r=>r.valor),[{deleted:true},{deleted:true}]);
 console.log('Zonas GPS SQL OK · permisos, dos empresas, reenvíos, caducidad y anonimización');
 await db.close();
})().catch(e=>{console.error(e.message);process.exitCode=1});

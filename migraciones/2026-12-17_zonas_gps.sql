-- Piloto de zonas. No habilita la subida de recorridos de la tabla rutas.
create table public.zonas_gps (
  empresa_id uuid not null,
  clave text not null check(length(clave)<=107),
  alumno_id integer,
  valor jsonb not null check(jsonb_typeof(valor)='object'),
  updated_at timestamptz not null default now(),
  vence date,
  retirada boolean not null default false,
  primary key (empresa_id,clave)
);
create index zonas_gps_alumno on public.zonas_gps(empresa_id,alumno_id) where not retirada;
alter table public.zonas_gps enable row level security;
revoke all on public.zonas_gps from public, anon, authenticated;
grant select,insert(empresa_id,clave,alumno_id,valor,updated_at),
 update(empresa_id,clave,alumno_id,valor,updated_at) on public.zonas_gps to authenticated;

create policy leer_zonas on public.zonas_gps for select to authenticated
using (empresa_id=(select coalesce(public.empresa_actual(),auth.uid())));
create policy escribir_zonas on public.zonas_gps for all to authenticated
using (empresa_id=(select coalesce(public.empresa_actual(),auth.uid()))
 and (alumno_id is not null or (select coalesce(public.rol_actual(),'jefe'))='jefe'))
with check (empresa_id=(select coalesce(public.empresa_actual(),auth.uid()))
 and (alumno_id is not null or (select coalesce(public.rol_actual(),'jefe'))='jefe'));

create function public.validar_zona_gps() returns trigger
language plpgsql security definer set search_path='' as $$
declare
  a record;
  prefijo text;
begin
  if auth.uid() is not null and new.empresa_id is distinct from coalesce(public.empresa_actual(),auth.uid()) then
    raise exception 'Acceso bloqueado por row-level security';
  end if;
  if tg_op='UPDATE' and (new.empresa_id,new.clave,new.alumno_id) is distinct from
                          (old.empresa_id,old.clave,old.alumno_id) then
    raise exception 'La zona o práctica pertenece a otra ficha';
  end if;
  new.updated_at:=clock_timestamp();
  if new.alumno_id is null then
    if new.clave !~ '^gps[.]z[.][0-9a-f-]{36}$' or
       (new.valor - array['vias','nombre','entorno']) <> '{"tipo":"zonaGPS","version":1}'::jsonb or
       jsonb_typeof(new.valor->'nombre') is distinct from 'string' or
       length(trim(new.valor->>'nombre')) not between 1 and 80 or
       jsonb_typeof(new.valor->'vias') is distinct from 'array' or
       jsonb_array_length(new.valor->'vias') not between 1 and 3000 or
       jsonb_typeof(new.valor->'entorno') is distinct from 'array' or
       jsonb_array_length(new.valor->'entorno')>2500 or octet_length(new.valor::text)>5000000 then
      raise exception 'Zona GPS incorrecta';
    end if;
    return new;
  end if;
  prefijo:='gps.p.'||encode(sha256(convert_to(new.empresa_id::text||':alumno:'||new.alumno_id::text,'UTF8')),'hex')||'.';
  if not starts_with(new.clave,prefijo) or right(new.clave,36) !~ '^[a-f0-9-]{36}$' or length(new.clave)<>107 then
    raise exception 'Referencia GPS incorrecta';
  end if;
  if (tg_op='UPDATE' and old.retirada) or new.valor='{"deleted":true}'::jsonb then
    new.retirada:=true;
  else
    select nombre,estado,fecha_fin,deleted into a from public.alumnos
      where empresa_id=new.empresa_id and id=new.alumno_id for share;
    if not found then raise exception 'Ficha no disponible'; end if;
    if a.estado in ('apto','aprobado','baja') then
      new.vence:=coalesce((a.fecha_fin+interval '6 months')::date,new.vence,(current_date+interval '6 months')::date);
    else new.vence:=null;
    end if;
    new.retirada:=coalesce(a.deleted,false) or coalesce(a.nombre like 'Alumno anonimizado%',false)
      or coalesce(new.vence<=current_date,false);
  end if;
  if new.retirada then
    new.valor:='{"deleted":true}'::jsonb;
  elsif (new.valor - array['plan','marcas']) <> '{}'::jsonb or
        jsonb_typeof(new.valor->'plan') is distinct from 'string' or
        new.valor->>'plan' !~ '^[0-9a-f]{64}$' or
        jsonb_typeof(new.valor->'marcas') is distinct from 'object' or octet_length(new.valor::text)>300000 or
        exists (select from jsonb_each(new.valor->'marcas') m
                where m.key !~ '^[0-9]{1,5}$' or m.value::text !~ '^([1-9]|[12][0-9]|3[01])$') then
    raise exception 'Solo se admiten marcas de cobertura';
  end if;
  return new;
end $$;
revoke all on function public.validar_zona_gps() from public,anon,authenticated;
create trigger validar_zona before insert or update on public.zonas_gps
for each row execute function public.validar_zona_gps();

-- Recalcular solo al cambiar el estado o retirar una ficha, sin escribir en alumnos.
create function public.revisar_cobertura_gps() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  update public.zonas_gps set updated_at=now()
    where empresa_id=new.empresa_id and alumno_id=new.id and not retirada;
  return new;
end $$;
revoke all on function public.revisar_cobertura_gps() from public,anon,authenticated;
create trigger revisar_cobertura_gps after update on public.alumnos
for each row when (new.deleted is distinct from old.deleted or
 new.estado is distinct from old.estado or new.fecha_fin is distinct from old.fecha_fin or
 (new.nombre is distinct from old.nombre and new.nombre like 'Alumno anonimizado%'))
execute function public.revisar_cobertura_gps();
select cron.schedule('retirar-cobertura-gps','35 3 * * *',
  $job$update public.zonas_gps set valor='{"deleted":true}'::jsonb where not retirada and vence<=current_date$job$);

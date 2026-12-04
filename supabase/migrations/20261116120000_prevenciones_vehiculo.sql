-- Prevenciones de vehículos (solicitado el 2026-11-16).
--
-- Decisiones del propietario:
-- * Se registra una falla vista o escuchada en un vehículo (solo descripción,
--   sin gravedad). Si es seria, el estado del vehículo se cambia como hasta
--   ahora (mantenimiento / fuera de servicio).
-- * Mientras está pendiente se muestra al reservar o asignar el vehículo, y
--   para iniciar un viaje con conductor o un traslado, o entregar un
--   alquiler, hay que confirmar que se revisó (los conductores no entran al
--   sistema: lo confirma quien inicia el servicio). Queda registrado quién,
--   cuándo, en qué servicio y con qué conductor. No bloquea la salida más
--   allá de esa confirmación (no retrasar una ambulancia).
-- * Se cierra como «resuelta» (qué se hizo) o «descartada» (motivo).
--   Registran y cierran administrador y operador; los tres roles consultan.
-- * No genera gastos ni mantenimientos: el costo va a Gastos como siempre.

-- ---------------------------------------------------------------------------
-- Tablas
-- ---------------------------------------------------------------------------

create table public.prevenciones_vehiculo (
  id uuid primary key default gen_random_uuid(),
  vehiculo_id uuid not null references public.vehiculos (id) on delete restrict,
  sucursal_id uuid not null references public.sucursales (id) on delete restrict,
  descripcion text not null check (length(btrim(descripcion)) between 1 and 500),
  estado text not null default 'pendiente' check (estado in ('pendiente', 'resuelta', 'descartada')),
  nota_cierre text check (nota_cierre is null or length(btrim(nota_cierre)) between 1 and 500),
  cerrada_en timestamptz,
  cerrada_por uuid references public.perfiles (id) on delete restrict,
  idempotencia uuid not null constraint prevenciones_vehiculo_idempotencia_key unique,
  created_at timestamptz not null default now(),
  creado_por uuid references public.perfiles (id) on delete restrict,
  constraint prevenciones_vehiculo_cierre_check
    check ((estado = 'pendiente') = (cerrada_en is null) and (estado = 'pendiente') = (nota_cierre is null))
);

comment on table public.prevenciones_vehiculo is
  'Fallas vistas o escuchadas en un vehículo. Pendientes: se confirman revisadas antes de cada salida (revisiones_prevencion).';

create index prevenciones_vehiculo_vehiculo_idx on public.prevenciones_vehiculo (vehiculo_id, estado, created_at desc);
create index prevenciones_vehiculo_pendientes_idx on public.prevenciones_vehiculo (vehiculo_id) where estado = 'pendiente';
create index prevenciones_vehiculo_sucursal_idx on public.prevenciones_vehiculo (sucursal_id);
create index prevenciones_vehiculo_creado_por_idx on public.prevenciones_vehiculo (creado_por);
create index prevenciones_vehiculo_cerrada_por_idx on public.prevenciones_vehiculo (cerrada_por);

create table public.revisiones_prevencion (
  id uuid primary key default gen_random_uuid(),
  prevencion_id uuid not null references public.prevenciones_vehiculo (id) on delete restrict,
  sucursal_id uuid not null references public.sucursales (id) on delete restrict,
  origen_tipo public.origen_ocupacion not null,
  origen_id uuid not null,
  -- Conductor asignado al servicio al revisar (los alquileres no tienen).
  conductor_id uuid references public.conductores (id) on delete restrict,
  observacion text check (observacion is null or length(btrim(observacion)) between 1 and 300),
  created_at timestamptz not null default now(),
  creado_por uuid references public.perfiles (id) on delete restrict,
  constraint revisiones_prevencion_unica unique (prevencion_id, origen_tipo, origen_id)
);

comment on table public.revisiones_prevencion is
  'Confirmación de que una falla pendiente se revisó antes de una salida (viaje, traslado o entrega de alquiler).';

create index revisiones_prevencion_origen_idx on public.revisiones_prevencion (origen_tipo, origen_id);
create index revisiones_prevencion_sucursal_idx on public.revisiones_prevencion (sucursal_id);
create index revisiones_prevencion_conductor_idx on public.revisiones_prevencion (conductor_id);
create index revisiones_prevencion_creado_por_idx on public.revisiones_prevencion (creado_por);

-- Historial: no se borran; la prevención solo cambia una vez (al cerrarse) y
-- la revisión nunca.
create trigger impedir_borrado before delete on public.prevenciones_vehiculo
for each row execute function private.impedir_borrado();
create trigger impedir_truncate before truncate on public.prevenciones_vehiculo
for each statement execute function private.impedir_borrado();
create trigger proteger_documento before update on public.prevenciones_vehiculo
for each row execute function private.proteger_documento('pendiente', 'estado', 'nota_cierre', 'cerrada_en', 'cerrada_por');

create trigger impedir_borrado before delete on public.revisiones_prevencion
for each row execute function private.impedir_borrado();
create trigger impedir_truncate before truncate on public.revisiones_prevencion
for each statement execute function private.impedir_borrado();
create trigger impedir_modificacion before update on public.revisiones_prevencion
for each row execute function private.impedir_modificacion();

-- Sucursal: la del vehículo (y la de la prevención en la revisión).
create trigger asignar_sucursal before insert or update on public.prevenciones_vehiculo
for each row execute function private.asignar_sucursal('vehiculos', 'vehiculo_id');
create trigger asignar_sucursal before insert or update on public.revisiones_prevencion
for each row execute function private.asignar_sucursal('prevenciones_vehiculo', 'prevencion_id', 'conductores', 'conductor_id', 'El conductor');

alter table public.prevenciones_vehiculo enable row level security;
alter table public.revisiones_prevencion enable row level security;
revoke all on public.prevenciones_vehiculo, public.revisiones_prevencion from anon, authenticated;
grant select on public.prevenciones_vehiculo, public.revisiones_prevencion to authenticated;

create policy prevenciones_vehiculo_select on public.prevenciones_vehiculo
for select to authenticated using ((select private.es_usuario_activo()));
create policy prevenciones_vehiculo_sucursal on public.prevenciones_vehiculo
as restrictive for all to authenticated
using (sucursal_id = any ((select private.sucursales_visibles())::uuid[]))
with check (sucursal_id = any ((select private.sucursales_visibles())::uuid[]));

create policy revisiones_prevencion_select on public.revisiones_prevencion
for select to authenticated using ((select private.es_usuario_activo()));
create policy revisiones_prevencion_sucursal on public.revisiones_prevencion
as restrictive for all to authenticated
using (sucursal_id = any ((select private.sucursales_visibles())::uuid[]))
with check (sucursal_id = any ((select private.sucursales_visibles())::uuid[]));

-- ---------------------------------------------------------------------------
-- Resumen de flota: cantidad de fallas pendientes (columna al final)
-- ---------------------------------------------------------------------------

create or replace view public.resumen_flota with (security_invoker = true) as
select
  v.id as vehiculo_id, v.codigo, v.placa, v.tipo, v.estado, v.activo, v.marca, v.modelo,
  u.km_actual, u.ultima_fecha, coalesce(u.en_recorrido, false) as en_recorrido,
  coalesce(d.recorridos, 0)::integer as recorridos,
  coalesce(d.descuadres, 0)::integer as descuadres,
  mt.regreso as ultimo_mantenimiento, mt.proximo_km, mt.proxima_fecha,
  (mt.proximo_km - u.km_actual) as km_para_mantenimiento,
  v.nombre,
  (select count(*) from public.prevenciones_vehiculo p
   where p.vehiculo_id = v.id and p.estado = 'pendiente')::integer as fallas_pendientes
from public.vehiculos v
left join lateral (
  select coalesce(r.km_llegada, r.km_salida) as km_actual, coalesce(r.llegada, r.salida) as ultima_fecha,
    r.km_llegada is null as en_recorrido
  from public.recorridos_vehiculo r
  where r.vehiculo_id = v.id
  order by r.salida desc, r.km_salida desc, r.origen_id desc
  limit 1
) u on true
left join lateral (
  select count(*) as recorridos, count(*) filter (where r.diferencia <> 0) as descuadres
  from public.recorridos_vehiculo r
  where r.vehiculo_id = v.id
) d on true
left join lateral (
  select m.regreso, m.proximo_km, m.proxima_fecha
  from public.mantenimientos_vehiculo m
  where m.vehiculo_id = v.id
  order by m.salida desc, m.id desc
  limit 1
) mt on true;

-- ---------------------------------------------------------------------------
-- Registrar y cerrar
-- ---------------------------------------------------------------------------

create function public.registrar_prevencion(p_idempotencia uuid, p_vehiculo_id uuid, p_descripcion text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_previa public.prevenciones_vehiculo;
  v_descripcion text;
begin
  perform private.exigir_rol('administrador', 'operador');
  perform private.exigir_clave(p_idempotencia);
  v_descripcion := private.texto(p_descripcion, 500, 'la falla observada', true);
  select * into v_previa from public.prevenciones_vehiculo where idempotencia = p_idempotencia;
  if v_previa.id is not null then
    perform private.exigir_misma_operacion(v_previa.vehiculo_id = p_vehiculo_id and v_previa.descripcion = v_descripcion);
    return v_previa.id;
  end if;

  if not exists (
    select 1 from public.vehiculos
    where id = p_vehiculo_id and activo and sucursal_id = any ((select private.sucursales_visibles())::uuid[])
  ) then
    raise exception 'Seleccione un vehículo activo.' using errcode = '22023';
  end if;

  insert into public.prevenciones_vehiculo (vehiculo_id, descripcion, idempotencia, creado_por)
  values (p_vehiculo_id, v_descripcion, p_idempotencia, auth.uid())
  returning id into v_id;

  perform private.registrar_bitacora(
    'prevenciones_vehiculo', v_id, 'registrar_prevencion', null, null,
    jsonb_build_object('vehiculo_id', p_vehiculo_id, 'descripcion', v_descripcion)
  );
  return v_id;
end;
$$;

-- Cierra una falla pendiente. Repetir el mismo cierre no hace nada.
create function public.cerrar_prevencion(p_prevencion_id uuid, p_estado text, p_nota text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_previa public.prevenciones_vehiculo;
  v_nota text;
begin
  perform private.exigir_rol('administrador', 'operador');
  if p_estado is null or p_estado not in ('resuelta', 'descartada') then
    raise exception 'Indique si la falla quedó resuelta o se descarta.' using errcode = '22023';
  end if;
  v_nota := private.texto(p_nota, 500,
    case p_estado when 'resuelta' then 'qué se hizo para resolverla' else 'el motivo para descartarla' end, true);

  select * into v_previa from public.prevenciones_vehiculo where id = p_prevencion_id for update;
  if v_previa.id is null or not (v_previa.sucursal_id = any ((select private.sucursales_visibles())::uuid[])) then
    raise exception 'Falla no encontrada.' using errcode = 'P0002';
  end if;
  if v_previa.estado <> 'pendiente' then
    if v_previa.estado = p_estado then
      return;
    end if;
    raise exception 'La falla ya fue cerrada como %.', v_previa.estado using errcode = '22023';
  end if;

  update public.prevenciones_vehiculo
  set estado = p_estado, nota_cierre = v_nota, cerrada_en = now(), cerrada_por = auth.uid()
  where id = p_prevencion_id;

  perform private.registrar_bitacora(
    'prevenciones_vehiculo', p_prevencion_id, 'cerrar_prevencion', v_nota,
    jsonb_build_object('estado', 'pendiente'),
    jsonb_build_object('estado', p_estado)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Revisión antes de salir
-- ---------------------------------------------------------------------------

-- Vehículo, conductor y si el servicio aún puede salir.
create function private.servicio_para_revision(p_origen_tipo public.origen_ocupacion, p_origen_id uuid)
returns table (vehiculo_id uuid, conductor_id uuid, por_salir boolean, entidad text)
language sql
stable
set search_path = ''
as $$
  select t.vehiculo_id, t.conductor_id, t.estado in ('solicitado', 'programado'), 'transportes'
  from public.transportes t where p_origen_tipo = 'transporte' and t.id = p_origen_id
  union all
  select t.vehiculo_id, t.conductor_id, t.estado in ('solicitado', 'programado'), 'traslados_ambulancia'
  from public.traslados_ambulancia t where p_origen_tipo = 'traslado' and t.id = p_origen_id
  union all
  select a.vehiculo_id, null::uuid, a.estado = 'reservado', 'alquileres'
  from public.alquileres a where p_origen_tipo = 'alquiler' and a.id = p_origen_id
$$;

-- Confirma que las fallas indicadas (las que se mostraron en pantalla) se
-- revisaron antes de esta salida. Devuelve cuántas quedaron registradas.
create function public.revisar_prevenciones(
  p_origen_tipo public.origen_ocupacion, p_origen_id uuid, p_prevenciones uuid[], p_observacion text default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_servicio record;
  v_observacion text;
  v_id uuid;
  v_previa public.prevenciones_vehiculo;
  v_registradas integer := 0;
begin
  perform private.exigir_rol('administrador', 'operador');
  v_observacion := private.texto(p_observacion, 300, 'la observación de la revisión', false);
  select * into v_servicio from private.servicio_para_revision(p_origen_tipo, p_origen_id);
  if not found then
    raise exception 'Servicio no encontrado.' using errcode = 'P0002';
  end if;
  perform private.exigir_registro_visible(v_servicio.entidad, p_origen_id);
  if not v_servicio.por_salir then
    raise exception 'El servicio ya salió o fue cancelado.' using errcode = '22023';
  end if;
  if v_servicio.vehiculo_id is null then
    raise exception 'Asigne el vehículo antes de revisar sus fallas.' using errcode = '22023';
  end if;
  if coalesce(cardinality(p_prevenciones), 0) = 0 then
    raise exception 'Indique las fallas revisadas.' using errcode = '22023';
  end if;

  foreach v_id in array p_prevenciones loop
    select * into v_previa from public.prevenciones_vehiculo where id = v_id;
    if v_previa.id is null or v_previa.vehiculo_id <> v_servicio.vehiculo_id then
      raise exception 'Una de las fallas no corresponde al vehículo del servicio. Recargue la página.' using errcode = '22023';
    end if;
    -- Si otro usuario la cerró mientras tanto, ya no hace falta revisarla.
    continue when v_previa.estado <> 'pendiente';
    insert into public.revisiones_prevencion (prevencion_id, origen_tipo, origen_id, conductor_id, observacion, creado_por)
    values (v_id, p_origen_tipo, p_origen_id, v_servicio.conductor_id, v_observacion, auth.uid())
    on conflict on constraint revisiones_prevencion_unica do nothing;
    if found then
      v_registradas := v_registradas + 1;
    end if;
  end loop;

  if v_registradas > 0 then
    perform private.registrar_bitacora(
      v_servicio.entidad, p_origen_id, 'revisar_prevenciones', v_observacion, null,
      jsonb_build_object('vehiculo_id', v_servicio.vehiculo_id, 'conductor_id', v_servicio.conductor_id,
        'prevenciones', to_jsonb(p_prevenciones))
    );
  end if;
  return v_registradas;
end;
$$;

-- Al salir: toda falla pendiente del vehículo debe estar revisada para esta salida.
create function private.exigir_prevenciones_revisadas(
  p_vehiculo_id uuid, p_origen_tipo public.origen_ocupacion, p_origen_id uuid
)
returns void
language plpgsql
stable
set search_path = ''
as $$
declare
  v_faltan text;
begin
  select string_agg(p.descripcion, '; ' order by p.created_at) into v_faltan
  from public.prevenciones_vehiculo p
  where p.vehiculo_id = p_vehiculo_id and p.estado = 'pendiente'
    and not exists (
      select 1 from public.revisiones_prevencion r
      where r.prevencion_id = p.id and r.origen_tipo = p_origen_tipo and r.origen_id = p_origen_id
    );
  if v_faltan is not null then
    raise exception 'El vehículo tiene fallas reportadas sin revisar: %. Confirme que se revisaron antes de salir (si se acaba de registrar una, recargue la página).',
      left(v_faltan, 300) using errcode = '22023';
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Iniciar viaje, iniciar traslado y entregar alquiler exigen la revisión.
-- Cada parche exige encontrar el texto exacto; si no, la migración falla.
-- ---------------------------------------------------------------------------

create function private.parchear_funcion(p_funcion regprocedure, p_patron text, p_reemplazo text, p_veces integer)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_definicion text := pg_get_functiondef(p_funcion);
  v_veces integer;
begin
  select count(*) into v_veces from regexp_matches(v_definicion, p_patron, 'g');
  if v_veces <> p_veces then
    raise exception 'Parche de %: se esperaban % coincidencias de «%» y hay %.', p_funcion, p_veces, p_patron, v_veces;
  end if;
  execute regexp_replace(v_definicion, p_patron, p_reemplazo, 'g');
end;
$$;

select private.parchear_funcion('public.iniciar_transporte(uuid,integer,text)',
  'v_motivo := private\.validar_km_salida\(v_transporte\.vehiculo_id,',
  'perform private.exigir_prevenciones_revisadas(v_transporte.vehiculo_id, ''transporte'', p_transporte_id); v_motivo := private.validar_km_salida(v_transporte.vehiculo_id,', 1);
select private.parchear_funcion('public.iniciar_traslado(uuid,integer,text)',
  'v_motivo := private\.validar_km_salida\(v_traslado\.vehiculo_id,',
  'perform private.exigir_prevenciones_revisadas(v_traslado.vehiculo_id, ''traslado'', p_traslado_id); v_motivo := private.validar_km_salida(v_traslado.vehiculo_id,', 1);
select private.parchear_funcion('public.entregar_alquiler(uuid,integer,public.nivel_combustible,text,text)',
  'v_motivo := private\.validar_km_salida\(v_alquiler\.vehiculo_id,',
  'perform private.exigir_prevenciones_revisadas(v_alquiler.vehiculo_id, ''alquiler'', p_alquiler_id); v_motivo := private.validar_km_salida(v_alquiler.vehiculo_id,', 1);

drop function private.parchear_funcion(regprocedure, text, text, integer);

-- ---------------------------------------------------------------------------
-- Privilegios
-- ---------------------------------------------------------------------------

revoke all on function private.servicio_para_revision(public.origen_ocupacion, uuid) from public, anon, authenticated;
revoke all on function private.exigir_prevenciones_revisadas(uuid, public.origen_ocupacion, uuid) from public, anon, authenticated;

do $$
declare
  f text;
begin
  foreach f in array array[
    'public.registrar_prevencion(uuid, uuid, text)',
    'public.cerrar_prevencion(uuid, text, text)',
    'public.revisar_prevenciones(public.origen_ocupacion, uuid, uuid[], text)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;

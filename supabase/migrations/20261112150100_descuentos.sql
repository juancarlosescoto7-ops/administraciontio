-- Descuentos a clientes (solicitado el 2026-11-12).
--
-- Decisiones del propietario:
--   1. Se otorgan en dos momentos: (a) «pactado» al registrar el servicio
--      (membresía, alquiler, viaje con conductor o traslado particular); se
--      guarda junto al precio pactado y se aplica solo cuando nace el cargo
--      (en la membresía, a cada cuota que se emite); (b) «posterior», sobre lo
--      que el cliente aún debe de cualquier cargo vigente, incluidos los
--      cargos administrativos.
--   2. En lempiras o en porcentaje; el porcentaje se convierte a lempiras con
--      2 decimales y se guardan ambos.
--   3. Solo el rol administrador (la base lo exige); además, la aplicación
--      tiene la función «otorgarDescuentos» que el desarrollador puede apagar.
--   4. Cuenta nueva 4900 «Descuentos concedidos» (cuenta de ingreso que
--      resta): Debe 4900 / Haber 1200 Cuentas por cobrar. El cargo conserva el
--      importe bruto; el ingreso neto = ingreso − descuentos, por actividad y
--      sucursal. No mueve dinero.
--
-- Reglas técnicas (sin reglas comerciales nuevas):
--   * Pendiente del cargo = monto − pagos aplicados − descuentos vigentes.
--   * Un descuento nunca supera lo pendiente: lo ya pagado no se descuenta.
--   * El porcentaje pactado se calcula sobre el precio pactado del servicio
--     (en el alquiler, sin los cargos adicionales de la devolución) o sobre
--     el precio de la cuota; el posterior, sobre el importe del cargo.
--   * Un descuento se reversa con motivo (asiento espejo); anular el cargo
--     reversa también sus descuentos. Nada se borra.
-- Requiere 20261112150000_descuentos_origen.sql aplicada antes.

-- ---------------------------------------------------------------------------
-- Cuenta contable
-- ---------------------------------------------------------------------------

insert into public.cuentas_contables (codigo, nombre, tipo)
values ('4900', 'Descuentos concedidos', 'ingreso');

-- ---------------------------------------------------------------------------
-- Descuento pactado en cada servicio (se aplica al nacer el cargo)
-- ---------------------------------------------------------------------------

do $$
declare
  t text;
begin
  foreach t in array array['membresias', 'alquileres', 'transportes', 'traslados_ambulancia'] loop
    execute format(
      'alter table public.%I
         add column descuento_tipo text,
         add column descuento_valor numeric(14, 2),
         add column descuento_motivo text', t);
    execute format(
      'alter table public.%I add constraint %I check (
         (descuento_tipo is null and descuento_valor is null and descuento_motivo is null)
         or (descuento_tipo = ''monto'' and descuento_valor > 0
             and length(btrim(descuento_motivo)) between 1 and 300)
         or (descuento_tipo = ''porcentaje'' and descuento_valor > 0 and descuento_valor <= 100
             and length(btrim(descuento_motivo)) between 1 and 300))',
      t, t || '_descuento_check');
  end loop;
end;
$$;

comment on column public.membresias.descuento_tipo is
  'Descuento pactado por cuota: monto (L por cuota) o porcentaje (del precio de la cuota). Se aplica a cada cuota que se emite.';

-- ---------------------------------------------------------------------------
-- Descuentos sobre cargos
-- ---------------------------------------------------------------------------

create table public.descuentos_cargo (
  id uuid primary key default gen_random_uuid(),
  cargo_id uuid not null,
  cliente_id uuid not null,
  sucursal_id uuid not null references public.sucursales (id) on delete restrict,
  origen text not null check (origen in ('pactado', 'posterior')),
  tipo text not null check (tipo in ('monto', 'porcentaje')),
  porcentaje numeric(5, 2) check (porcentaje > 0 and porcentaje <= 100),
  monto numeric(14, 2) not null check (monto > 0),
  fecha date not null,
  motivo text not null check (length(btrim(motivo)) between 1 and 300),
  estado public.estado_aplicacion not null default 'vigente',
  -- Clave de la operación: un reintento no repite el descuento. En el
  -- pactado es el propio cargo.
  idempotencia uuid not null constraint descuentos_cargo_idempotencia_key unique,
  motivo_reverso text,
  reversado_en timestamptz,
  reversado_por uuid references public.perfiles (id) on delete restrict,
  created_at timestamptz not null default now(),
  creado_por uuid references public.perfiles (id) on delete restrict,
  constraint descuentos_cargo_cargo_fkey foreign key (cargo_id, cliente_id)
    references public.cargos_cliente (id, cliente_id) on delete restrict,
  constraint descuentos_cargo_tipo_porcentaje_check check ((tipo = 'porcentaje') = (porcentaje is not null)),
  constraint descuentos_cargo_reverso_check
    check ((estado = 'reversada') = (reversado_en is not null and motivo_reverso is not null))
);

comment on table public.descuentos_cargo is
  'Descuentos sobre cargos a clientes. Asiento D 4900 Descuentos concedidos / H 1200 Cuentas por cobrar. Pendiente del cargo = monto − aplicado − descontado.';

-- Un solo descuento pactado por cargo (aunque se reverse).
create unique index descuentos_cargo_pactado_key on public.descuentos_cargo (cargo_id) where origen = 'pactado';
create index descuentos_cargo_cargo_idx on public.descuentos_cargo (cargo_id, estado);
create index descuentos_cargo_cargo_cliente_idx on public.descuentos_cargo (cargo_id, cliente_id);
create index descuentos_cargo_cliente_idx on public.descuentos_cargo (cliente_id);
create index descuentos_cargo_fecha_idx on public.descuentos_cargo (fecha);
create index descuentos_cargo_sucursal_idx on public.descuentos_cargo (sucursal_id);
create index descuentos_cargo_creado_por_idx on public.descuentos_cargo (creado_por);
create index descuentos_cargo_reversado_por_idx on public.descuentos_cargo (reversado_por);

create trigger impedir_borrado before delete on public.descuentos_cargo
for each row execute function private.impedir_borrado();
create trigger impedir_truncate before truncate on public.descuentos_cargo
for each statement execute function private.impedir_borrado();
create trigger proteger_documento before update on public.descuentos_cargo
for each row execute function private.proteger_documento(
  'vigente', 'estado', 'motivo_reverso', 'reversado_en', 'reversado_por');
-- La sucursal es la del cargo.
create trigger asignar_sucursal before insert or update on public.descuentos_cargo
for each row execute function private.asignar_sucursal('cargos_cliente', 'cargo_id');

alter table public.descuentos_cargo enable row level security;
revoke all on public.descuentos_cargo from anon, authenticated;
grant select on public.descuentos_cargo to authenticated;
-- Como los cargos y las aplicaciones: los tres roles consultan.
create policy descuentos_cargo_select on public.descuentos_cargo
for select to authenticated
using ((select private.es_usuario_activo()));
create policy descuentos_cargo_sucursal on public.descuentos_cargo
as restrictive for all to authenticated
using (sucursal_id = any ((select private.sucursales_visibles())::uuid[]))
with check (sucursal_id = any ((select private.sucursales_visibles())::uuid[]));

-- Total descontado (vigente) de un cargo.
create function private.descontado(p_cargo_id uuid)
returns numeric
language sql
stable
set search_path = ''
as $$
  select coalesce(sum(d.monto), 0)::numeric(14, 2)
  from public.descuentos_cargo d
  where d.cargo_id = p_cargo_id and d.estado = 'vigente'
$$;

-- ---------------------------------------------------------------------------
-- Saldo de cada cargo: el descuento reduce lo pendiente
-- ---------------------------------------------------------------------------

create or replace view public.saldos_cargos with (security_invoker = true) as
select
  c.id, c.cliente_id, cl.nombre as cliente_nombre, c.actividad, c.cuenta_ingreso_id,
  c.origen_tipo, c.origen_id, c.concepto, c.fecha, c.vencimiento, c.monto, c.estado,
  c.motivo_anulacion, c.anulado_en, c.created_at,
  coalesce(a.aplicado, 0)::numeric(14, 2) as aplicado,
  (case when c.estado = 'vigente' then c.monto - coalesce(a.aplicado, 0) - coalesce(d.descontado, 0) else 0 end)::numeric(14, 2)
    as pendiente,
  coalesce(d.descontado, 0)::numeric(14, 2) as descontado
from public.cargos_cliente c
join public.clientes cl on cl.id = c.cliente_id
left join lateral (
  select sum(ap.monto) as aplicado
  from public.aplicaciones_cobro ap
  where ap.cargo_id = c.id and ap.estado = 'vigente'
) a on true
left join lateral (
  select sum(x.monto) as descontado
  from public.descuentos_cargo x
  where x.cargo_id = c.id and x.estado = 'vigente'
) d on true;

-- Saldo por cliente: también el total descontado (columna nueva al final).
create or replace view public.saldos_clientes with (security_invoker = true) as
select
  cl.id as cliente_id, cl.nombre as cliente_nombre, cl.activo,
  coalesce(cargos.total, 0)::numeric(14, 2) as total_cargos,
  coalesce(cargos.aplicado, 0)::numeric(14, 2) as total_aplicado,
  coalesce(cargos.pendiente, 0)::numeric(14, 2) as pendiente,
  coalesce(cobros.disponible, 0)::numeric(14, 2) as saldo_a_favor,
  cargos.proximo_vencimiento,
  coalesce(cargos.descontado, 0)::numeric(14, 2) as total_descontado
from public.clientes cl
left join lateral (
  select sum(s.monto) as total, sum(s.aplicado) as aplicado, sum(s.pendiente) as pendiente,
    sum(s.descontado) as descontado,
    min(s.vencimiento) filter (where s.pendiente > 0) as proximo_vencimiento
  from public.saldos_cargos s
  where s.cliente_id = cl.id and s.estado = 'vigente'
) cargos on true
left join lateral (
  select sum(s.disponible) as disponible
  from public.saldos_cobros s
  where s.cliente_id = cl.id and s.estado = 'confirmado'
) cobros on true
where exists (select 1 from public.cargos_cliente c where c.cliente_id = cl.id)
   or exists (select 1 from public.cobros_cliente c where c.cliente_id = cl.id);

-- Cuotas de membresía: también exponen lo descontado (columna nueva al final).
create or replace view public.saldos_periodos with (security_invoker = true) as
select
  p.id, p.membresia_id, m.cliente_id, p.inicio, p.fin, p.precio, p.cupo_asignado,
  p.modalidad_cupo, p.dias_gracia, p.limite_pago, p.cargo_id, p.created_at,
  c.estado as cargo_estado,
  coalesce(c.aplicado, 0)::numeric(14, 2) as aplicado,
  coalesce(c.pendiente, 0)::numeric(14, 2) as pendiente,
  (coalesce(c.pendiente, 0) > 0
    and p.limite_pago < (now() at time zone 'America/Tegucigalpa')::date) as vencida,
  coalesce(c.descontado, 0)::numeric(14, 2) as descontado
from public.periodos_membresia p
join public.membresias m on m.id = p.membresia_id
left join public.saldos_cargos c on c.id = p.cargo_id;

-- ---------------------------------------------------------------------------
-- Operaciones internas
-- ---------------------------------------------------------------------------

-- Registra el descuento y su asiento. El llamador tiene bloqueado el cargo y
-- validó que el importe no supera lo pendiente.
create function private.registrar_descuento(
  p_cargo public.cargos_cliente,
  p_origen text,
  p_tipo text,
  p_porcentaje numeric,
  p_monto numeric,
  p_motivo text,
  p_fecha date,
  p_idempotencia uuid
)
returns uuid
language plpgsql
set search_path = ''
as $$
declare
  v_id uuid;
begin
  insert into public.descuentos_cargo (
    cargo_id, cliente_id, origen, tipo, porcentaje, monto, fecha, motivo, idempotencia, creado_por
  )
  values (
    p_cargo.id, p_cargo.cliente_id, p_origen, p_tipo, p_porcentaje, p_monto, p_fecha, p_motivo,
    p_idempotencia, auth.uid()
  )
  returning id into v_id;

  perform private.registrar_asiento(
    p_fecha, 'Descuento: ' || p_cargo.concepto, p_cargo.actividad, 'descuento', v_id,
    jsonb_build_array(private.linea('4900', p_monto, 0), private.linea('1200', 0, p_monto))
  );
  return v_id;
end;
$$;

-- Aplica al cargo recién emitido el descuento pactado en su servicio (o en la
-- membresía, para una cuota). Sin descuento pactado no hace nada; tampoco si
-- el cargo ya recibió su descuento pactado.
create function private.aplicar_descuento_pactado(p_cargo_id uuid)
returns numeric
language plpgsql
set search_path = ''
as $$
declare
  v_cargo public.cargos_cliente;
  v_tipo text;
  v_valor numeric(14, 2);
  v_motivo text;
  v_base numeric(14, 2);
  v_pendiente numeric(14, 2);
  v_monto numeric(14, 2);
begin
  select * into v_cargo from public.cargos_cliente where id = p_cargo_id for update;
  if v_cargo.id is null or v_cargo.estado <> 'vigente'
     or exists (select 1 from public.descuentos_cargo where cargo_id = p_cargo_id and origen = 'pactado') then
    return 0;
  end if;

  case v_cargo.origen_tipo::text
    when 'alquiler' then
      select x.descuento_tipo, x.descuento_valor, x.descuento_motivo, x.precio_pactado
      into v_tipo, v_valor, v_motivo, v_base
      from public.alquileres x where x.id = v_cargo.origen_id;
    when 'transporte' then
      select x.descuento_tipo, x.descuento_valor, x.descuento_motivo, v_cargo.monto
      into v_tipo, v_valor, v_motivo, v_base
      from public.transportes x where x.id = v_cargo.origen_id;
    when 'traslado_ambulancia' then
      select x.descuento_tipo, x.descuento_valor, x.descuento_motivo, v_cargo.monto
      into v_tipo, v_valor, v_motivo, v_base
      from public.traslados_ambulancia x where x.id = v_cargo.origen_id;
    when 'periodo_membresia' then
      -- El período se inserta después de su cargo: generar_periodo vuelve a
      -- llamar a esta función cuando ya existe.
      select m.descuento_tipo, m.descuento_valor, m.descuento_motivo, v_cargo.monto
      into v_tipo, v_valor, v_motivo, v_base
      from public.periodos_membresia p join public.membresias m on m.id = p.membresia_id
      where p.id = v_cargo.origen_id;
    else
      return 0;
  end case;
  if v_tipo is null then
    return 0;
  end if;

  v_pendiente := v_cargo.monto
    - coalesce((select sum(a.monto) from public.aplicaciones_cobro a
                where a.cargo_id = p_cargo_id and a.estado = 'vigente'), 0)
    - private.descontado(p_cargo_id);
  v_monto := least(
    case v_tipo when 'monto' then v_valor else round(coalesce(v_base, v_cargo.monto) * v_valor / 100, 2) end,
    v_pendiente
  );
  if v_monto is null or v_monto <= 0 then
    return 0;
  end if;

  perform private.registrar_descuento(
    v_cargo, 'pactado', v_tipo, case when v_tipo = 'porcentaje' then v_valor end, v_monto,
    v_motivo, v_cargo.fecha, p_cargo_id
  );
  return v_monto;
end;
$$;

-- Reversa los descuentos vigentes de un cargo (al anularlo).
create function private.reversar_descuentos_cargo(p_cargo_id uuid, p_motivo text)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_descuento uuid;
begin
  for v_descuento in
    select id from public.descuentos_cargo
    where cargo_id = p_cargo_id and estado = 'vigente'
    order by id
    for update
  loop
    update public.descuentos_cargo
    set estado = 'reversada', motivo_reverso = left(p_motivo, 300), reversado_en = now(), reversado_por = auth.uid()
    where id = v_descuento;
    perform private.reversar_asiento('descuento', v_descuento, 'Reverso de descuento: ' || p_motivo);
  end loop;
end;
$$;

-- Saldo a favor aplicado a un cargo recién generado: nunca más de lo que
-- queda pendiente tras el descuento pactado (la clave sigue siendo el cargo).
create or replace function private.aplicar_anticipo(p_cargo_id uuid, p_monto numeric)
returns void
language plpgsql
set search_path = ''
as $$
declare
  v_monto numeric(14, 2);
begin
  if coalesce(p_monto, 0) > 0 then
    select least(p_monto, s.pendiente) into v_monto from public.saldos_cargos s where s.id = p_cargo_id;
    if coalesce(v_monto, 0) > 0 then
      perform public.aplicar_saldo_a_favor(p_cargo_id, p_cargo_id, v_monto);
    end if;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- Operaciones públicas (solo administrador)
-- ---------------------------------------------------------------------------

create function private.validar_descuento(p_tipo text, p_valor numeric)
returns void
language plpgsql
immutable
set search_path = ''
as $$
begin
  if p_tipo is null or p_tipo not in ('monto', 'porcentaje') then
    raise exception 'Indique si el descuento es en lempiras o en porcentaje.' using errcode = '22023';
  end if;
  if p_valor is null or p_valor <= 0 or p_valor <> round(p_valor, 2) then
    raise exception 'El descuento debe ser mayor que cero y tener como máximo 2 decimales.' using errcode = '22023';
  end if;
  if p_tipo = 'porcentaje' and p_valor > 100 then
    raise exception 'El porcentaje no puede ser mayor que 100.' using errcode = '22023';
  end if;
  if p_tipo = 'monto' and p_valor > 999999999999.99 then
    raise exception 'El descuento es demasiado grande.' using errcode = '22023';
  end if;
end;
$$;

-- Fija, cambia o quita (p_tipo nulo) el descuento pactado de un servicio.
-- p_servicio: membresia | alquiler | transporte | traslado.
-- En servicios, solo antes de que nazca el cargo. En la membresía vale para
-- las cuotas que se emitan; con p_incluir_emitidas también para las cuotas ya
-- emitidas que siguen sin pagos ni descuentos (así se usa al darla de alta).
-- Devuelve cuántas cuotas emitidas recibieron el descuento.
create function public.pactar_descuento(
  p_servicio text,
  p_servicio_id uuid,
  p_tipo text,
  p_valor numeric,
  p_motivo text,
  p_incluir_emitidas boolean default false
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tabla text;
  v_motivo text;
  v_precio numeric(14, 2);
  v_estado text;
  v_tipo_traslado text;
  v_cargo uuid;
  v_antes jsonb;
  v_cuotas integer := 0;
  v_cuota uuid;
begin
  perform private.exigir_rol('administrador');
  v_tabla := case p_servicio
    when 'membresia' then 'membresias' when 'alquiler' then 'alquileres'
    when 'transporte' then 'transportes' when 'traslado' then 'traslados_ambulancia' end;
  if v_tabla is null or p_servicio_id is null then
    raise exception 'Servicio no válido.' using errcode = '22023';
  end if;
  perform private.exigir_registro_visible(v_tabla, p_servicio_id);

  if p_tipo is null then
    v_motivo := private.texto(p_motivo, 300, 'el motivo', false);
  else
    perform private.validar_descuento(p_tipo, p_valor);
    v_motivo := private.texto(p_motivo, 300, 'el motivo del descuento', true);
  end if;

  if p_servicio = 'membresia' then
    select x.precio_pactado, x.estado::text, null, null,
      jsonb_build_object('descuento_tipo', x.descuento_tipo, 'descuento_valor', x.descuento_valor, 'descuento_motivo', x.descuento_motivo)
    into v_precio, v_estado, v_tipo_traslado, v_cargo, v_antes
    from public.membresias x where x.id = p_servicio_id for update;
  elsif p_servicio = 'alquiler' then
    select x.precio_pactado, x.estado::text, null, x.cargo_id,
      jsonb_build_object('descuento_tipo', x.descuento_tipo, 'descuento_valor', x.descuento_valor, 'descuento_motivo', x.descuento_motivo)
    into v_precio, v_estado, v_tipo_traslado, v_cargo, v_antes
    from public.alquileres x where x.id = p_servicio_id for update;
  elsif p_servicio = 'transporte' then
    select x.precio_pactado, x.estado::text, null, x.cargo_id,
      jsonb_build_object('descuento_tipo', x.descuento_tipo, 'descuento_valor', x.descuento_valor, 'descuento_motivo', x.descuento_motivo)
    into v_precio, v_estado, v_tipo_traslado, v_cargo, v_antes
    from public.transportes x where x.id = p_servicio_id for update;
  else
    select x.precio_pactado, x.estado::text, x.tipo::text, x.cargo_id,
      jsonb_build_object('descuento_tipo', x.descuento_tipo, 'descuento_valor', x.descuento_valor, 'descuento_motivo', x.descuento_motivo)
    into v_precio, v_estado, v_tipo_traslado, v_cargo, v_antes
    from public.traslados_ambulancia x where x.id = p_servicio_id for update;
  end if;
  if v_estado is null then
    raise exception 'Servicio no encontrado.' using errcode = 'P0002';
  end if;

  if p_servicio = 'membresia' then
    if v_estado = 'cancelada' then
      raise exception 'La membresía está cancelada: ya no emite cuotas.' using errcode = '22023';
    end if;
  else
    if v_cargo is not null or v_estado in ('devuelto', 'completado', 'cancelado') then
      raise exception 'El servicio ya está cerrado: otorgue el descuento sobre su cargo.' using errcode = '22023';
    end if;
    if p_servicio = 'traslado' and v_tipo_traslado <> 'particular' then
      raise exception 'Solo un traslado particular tiene precio que descontar.' using errcode = '22023';
    end if;
  end if;
  if p_tipo = 'monto' and v_precio is not null and p_valor > v_precio then
    raise exception 'El descuento (%) no puede superar el precio pactado (%).',
      private.lempiras(p_valor), private.lempiras(v_precio) using errcode = '22023';
  end if;

  if p_servicio = 'membresia' then
    update public.membresias
    set descuento_tipo = p_tipo, descuento_valor = case when p_tipo is not null then p_valor end,
      descuento_motivo = case when p_tipo is not null then v_motivo end
    where id = p_servicio_id;
  elsif p_servicio = 'alquiler' then
    update public.alquileres
    set descuento_tipo = p_tipo, descuento_valor = case when p_tipo is not null then p_valor end,
      descuento_motivo = case when p_tipo is not null then v_motivo end, updated_at = now(), actualizado_por = auth.uid()
    where id = p_servicio_id;
  elsif p_servicio = 'transporte' then
    update public.transportes
    set descuento_tipo = p_tipo, descuento_valor = case when p_tipo is not null then p_valor end,
      descuento_motivo = case when p_tipo is not null then v_motivo end, updated_at = now(), actualizado_por = auth.uid()
    where id = p_servicio_id;
  else
    update public.traslados_ambulancia
    set descuento_tipo = p_tipo, descuento_valor = case when p_tipo is not null then p_valor end,
      descuento_motivo = case when p_tipo is not null then v_motivo end, updated_at = now(), actualizado_por = auth.uid()
    where id = p_servicio_id;
  end if;

  -- Cuotas ya emitidas que siguen intactas (sin pagos ni descuentos).
  if p_servicio = 'membresia' and p_tipo is not null and coalesce(p_incluir_emitidas, false) then
    for v_cuota in
      select c.id
      from public.periodos_membresia p
      join public.cargos_cliente c on c.id = p.cargo_id
      where p.membresia_id = p_servicio_id and c.estado = 'vigente'
        and not exists (select 1 from public.aplicaciones_cobro a where a.cargo_id = c.id and a.estado = 'vigente')
        and not exists (select 1 from public.descuentos_cargo d where d.cargo_id = c.id)
      order by p.inicio
    loop
      if private.aplicar_descuento_pactado(v_cuota) > 0 then
        v_cuotas := v_cuotas + 1;
      end if;
    end loop;
  end if;

  perform private.registrar_bitacora(
    v_tabla, p_servicio_id, 'pactar_descuento', v_motivo, v_antes,
    jsonb_build_object('descuento_tipo', p_tipo, 'descuento_valor', case when p_tipo is not null then p_valor end,
      'cuotas_emitidas_descontadas', v_cuotas)
  );
  return v_cuotas;
end;
$$;

-- Descuento sobre lo que el cliente aún debe de un cargo vigente.
create function public.otorgar_descuento(
  p_idempotencia uuid,
  p_cargo_id uuid,
  p_tipo text,
  p_valor numeric,
  p_motivo text
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_existente public.descuentos_cargo;
  v_cargo public.cargos_cliente;
  v_motivo text;
  v_monto numeric(14, 2);
  v_pendiente numeric(14, 2);
  v_id uuid;
begin
  perform private.exigir_rol('administrador');
  perform private.exigir_clave(p_idempotencia);
  perform private.validar_descuento(p_tipo, p_valor);
  v_motivo := private.texto(p_motivo, 300, 'el motivo del descuento', true);

  select * into v_cargo from public.cargos_cliente where id = p_cargo_id for update;
  if v_cargo.id is null or not (v_cargo.sucursal_id = any (private.sucursales_visibles())) then
    raise exception 'Cargo no encontrado.' using errcode = 'P0002';
  end if;

  select * into v_existente from public.descuentos_cargo where idempotencia = p_idempotencia;
  if v_existente.id is not null then
    perform private.exigir_misma_operacion(v_existente.cargo_id = p_cargo_id and v_existente.tipo = p_tipo);
    return v_existente.id;
  end if;

  if v_cargo.estado <> 'vigente' then
    raise exception 'El cargo está anulado.' using errcode = '22023';
  end if;
  v_monto := case p_tipo when 'monto' then p_valor else round(v_cargo.monto * p_valor / 100, 2) end;
  if v_monto <= 0 then
    raise exception 'El descuento calculado es de L 0.00: aumente el porcentaje.' using errcode = '22023';
  end if;
  v_pendiente := v_cargo.monto
    - coalesce((select sum(a.monto) from public.aplicaciones_cobro a
                where a.cargo_id = p_cargo_id and a.estado = 'vigente'), 0)
    - private.descontado(p_cargo_id);
  if v_monto > v_pendiente then
    raise exception 'El descuento (%) supera lo pendiente del cargo (%). Lo ya pagado no se descuenta.',
      private.lempiras(v_monto), private.lempiras(v_pendiente) using errcode = '22023';
  end if;

  v_id := private.registrar_descuento(
    v_cargo, 'posterior', p_tipo, case when p_tipo = 'porcentaje' then p_valor end, v_monto,
    v_motivo, private.hoy(), p_idempotencia
  );
  perform private.registrar_bitacora(
    'cargos_cliente', p_cargo_id, 'otorgar_descuento', v_motivo,
    jsonb_build_object('pendiente', v_pendiente),
    jsonb_build_object('descuento_id', v_id, 'tipo', p_tipo, 'valor', p_valor, 'monto', v_monto)
  );
  return v_id;
end;
$$;

-- Reverso con motivo: lo descontado vuelve a quedar pendiente.
create function public.reversar_descuento(p_descuento_id uuid, p_motivo text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_motivo text;
  v_descuento public.descuentos_cargo;
  v_cargo public.cargos_cliente;
begin
  perform private.exigir_rol('administrador');
  v_motivo := private.texto(p_motivo, 300, 'el motivo', true);

  select * into v_descuento from public.descuentos_cargo where id = p_descuento_id;
  if v_descuento.id is null or not (v_descuento.sucursal_id = any (private.sucursales_visibles())) then
    raise exception 'Descuento no encontrado.' using errcode = 'P0002';
  end if;
  -- Mismo orden de bloqueo que las demás operaciones: primero el cargo.
  select * into v_cargo from public.cargos_cliente where id = v_descuento.cargo_id for update;
  select * into v_descuento from public.descuentos_cargo where id = p_descuento_id for update;
  if v_descuento.estado <> 'vigente' then
    raise exception 'El descuento ya fue reversado.' using errcode = '22023';
  end if;
  if v_cargo.estado <> 'vigente' then
    raise exception 'El cargo está anulado.' using errcode = '22023';
  end if;

  update public.descuentos_cargo
  set estado = 'reversada', motivo_reverso = v_motivo, reversado_en = now(), reversado_por = auth.uid()
  where id = p_descuento_id;
  perform private.reversar_asiento('descuento', p_descuento_id, 'Reverso de descuento: ' || v_cargo.concepto);
  perform private.registrar_bitacora(
    'cargos_cliente', v_cargo.id, 'reversar_descuento', v_motivo,
    jsonb_build_object('descuento_id', p_descuento_id, 'monto', v_descuento.monto, 'estado', 'vigente'),
    jsonb_build_object('descuento_id', p_descuento_id, 'estado', 'reversada')
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Ajustes puntuales de funciones existentes. Cada parche exige encontrar el
-- texto exacto el número de veces indicado; si no, la migración falla entera.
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

-- Lo pendiente de un cargo descuenta los descuentos vigentes en: la
-- validación de cada aplicación de cobro, la morosidad de las membresías y el
-- reparto automático de cada cobro nuevo.
select private.parchear_funcion('private.validar_aplicacion()',
  'from public\.aplicaciones_cobro where cargo_id = new\.cargo_id and estado = ''vigente'';',
  'from public.aplicaciones_cobro where cargo_id = new.cargo_id and estado = ''vigente''; v_aplicado := v_aplicado + private.descontado(new.cargo_id);', 1);
select private.parchear_funcion('private.inicio_morosidad(uuid,date)',
  'and c\.monto > coalesce\(\(',
  'and c.monto - private.descontado(c.id) > coalesce((', 1);
select private.parchear_funcion(
  'public.registrar_cobro(uuid,uuid,uuid,date,public.metodo_pago,text,numeric,jsonb)',
  'select c\.id, c\.monto - coalesce\(\(',
  'select c.id, c.monto - private.descontado(c.id) - coalesce((', 1);

-- Anular un cargo reversa también sus descuentos.
select private.parchear_funcion('public.anular_cargo(uuid,text)',
  'update public\.cargos_cliente\s+set estado = ''anulado''',
  'perform private.reversar_descuentos_cargo(p_cargo_id, ''Anulación del cargo: '' || v_motivo); update public.cargos_cliente set estado = ''anulado''', 1);

-- El descuento pactado se aplica al nacer el cargo del servicio y, en la
-- membresía, cuando ya existe el período de la cuota.
select private.parchear_funcion(
  'private.registrar_cargo_servicio(uuid,public.origen_cargo,uuid,text,text,date,date,numeric)',
  'return v_id;',
  'perform private.aplicar_descuento_pactado(v_id); return v_id;', 1);
select private.parchear_funcion('private.generar_periodo(public.membresias)',
  'v_cargo, auth\.uid\(\)\s*\);',
  'v_cargo, auth.uid()); if v_cargo is not null then perform private.aplicar_descuento_pactado(v_cargo); end if;', 1);

-- Sucursal del asiento de un descuento: la del descuento (la de su cargo).
select private.parchear_funcion('private.asignar_sucursal()',
  'when ''aplicacion'' then ''aplicaciones_cobro''',
  'when ''aplicacion'' then ''aplicaciones_cobro'' when ''descuento'' then ''descuentos_cargo''', 1);

-- Informe de ingresos: la línea del descuento muestra el cliente de su cargo.
select private.parchear_funcion('public.reporte_ingresos(date,date,public.actividad)',
  'left join public\.cargos_cliente cg on r\.origen_tipo = ''cargo'' and cg\.id = r\.origen_id',
  'left join public.descuentos_cargo dc on r.origen_tipo = ''descuento'' and dc.id = r.origen_id left join public.cargos_cliente cg on cg.id = case r.origen_tipo when ''cargo'' then r.origen_id when ''descuento'' then dc.cargo_id end', 1);
select private.parchear_funcion('public.reporte_ingresos(date,date,public.actividad)',
  'coalesce\(cg\.concepto, r\.concepto\)',
  'case when r.origen_tipo = ''descuento'' then r.concepto else coalesce(cg.concepto, r.concepto) end', 2);

drop function private.parchear_funcion(regprocedure, text, text, integer);

-- ---------------------------------------------------------------------------
-- Privilegios
-- ---------------------------------------------------------------------------

revoke all on function private.descontado(uuid) from public, anon, authenticated;
revoke all on function private.registrar_descuento(public.cargos_cliente, text, text, numeric, numeric, text, date, uuid)
  from public, anon, authenticated;
revoke all on function private.aplicar_descuento_pactado(uuid) from public, anon, authenticated;
revoke all on function private.reversar_descuentos_cargo(uuid, text) from public, anon, authenticated;
revoke all on function private.validar_descuento(text, numeric) from public, anon, authenticated;
revoke all on function private.aplicar_anticipo(uuid, numeric) from public, anon, authenticated;

revoke all on function public.pactar_descuento(text, uuid, text, numeric, text, boolean) from public, anon;
grant execute on function public.pactar_descuento(text, uuid, text, numeric, text, boolean) to authenticated;
revoke all on function public.otorgar_descuento(uuid, uuid, text, numeric, text) from public, anon;
grant execute on function public.otorgar_descuento(uuid, uuid, text, numeric, text) to authenticated;
revoke all on function public.reversar_descuento(uuid, text) from public, anon;
grant execute on function public.reversar_descuento(uuid, text) to authenticated;

-- Sucursales, parte 1 (solicitado el 2026-11-08; cambia el «un solo
-- establecimiento» del §1).
--
-- * public.sucursales: Talanga, Cantarranas y Central. Los datos existentes
--   pasan a Talanga (decisión del propietario).
-- * perfiles.sucursal_id: con valor, el usuario solo ve y registra en esa
--   sucursal; vacío, ve todas (administrador general y desarrollador). Solo el
--   desarrollador lo cambia (public.asignar_sucursal_usuario).
-- * Cada tabla operativa lleva sucursal_id. Un disparador la asigna sola:
--   desde el registro del que depende (cliente, caja, gasto, servicio…) o,
--   para lo que no depende de nada, desde el contexto (sucursal del usuario o
--   la elegida en la barra por quien ve todas, cabecera x-erp-sucursal).
--   El mismo disparador impide escribir en otra sucursal y mezclar sucursales
--   (vehículo, caja, beneficiario… de otra sucursal).
-- * Lectura: una política RESTRICTIVA por tabla limita a las sucursales
--   visibles; las vistas (security_invoker) heredan el filtro. Las funciones
--   SECURITY DEFINER que listan o informan se filtran con vistas privadas.
-- * Las transferencias entre cajas de distintas sucursales quedan para la
--   parte 2 (necesitan una cuenta puente para que cada sucursal cuadre).

-- ---------------------------------------------------------------------------
-- Sucursales
-- ---------------------------------------------------------------------------

create table public.sucursales (
  id uuid primary key default gen_random_uuid(),
  codigo text not null unique check (codigo ~ '^[a-z][a-z0-9_]{1,29}$'),
  nombre text not null unique check (length(btrim(nombre)) between 1 and 60),
  orden integer not null default 0,
  activo boolean not null default true,
  created_at timestamptz not null default now()
);

comment on table public.sucursales is
  'Sucursales de la empresa. Central es la administración general.';

insert into public.sucursales (codigo, nombre, orden) values
  ('talanga', 'Talanga', 1),
  ('cantarranas', 'Cantarranas', 2),
  ('central', 'Central', 3);

alter table public.perfiles
  add column sucursal_id uuid references public.sucursales (id) on delete restrict;

comment on column public.perfiles.sucursal_id is
  'Sucursal del usuario. Vacío: ve todas. Solo cambia con public.asignar_sucursal_usuario.';

create index perfiles_sucursal_idx on public.perfiles (sucursal_id);

-- ---------------------------------------------------------------------------
-- Sucursales permitidas, filtro y contexto
-- ---------------------------------------------------------------------------

-- Las que el usuario puede ver: la suya, o todas si no tiene. Sin sesión
-- (propietario de la base) todas.
create function private.sucursales_permitidas()
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select case
    when auth.uid() is null then
      (select coalesce(array_agg(s.id), '{}') from public.sucursales s)
    else coalesce((
      select case
        when p.sucursal_id is null then
          (select coalesce(array_agg(s.id), '{}') from public.sucursales s where s.activo)
        else array[p.sucursal_id]
      end
      from public.perfiles p
      where p.id = auth.uid() and p.activo
    ), '{}')
  end
$$;

-- Sucursal elegida en la barra (cabecera x-erp-sucursal), solo si está permitida.
create function private.sucursal_filtro()
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_texto text;
  v_id uuid;
begin
  v_texto := nullif(current_setting('request.headers', true), '')::json ->> 'x-erp-sucursal';
  if v_texto is null or v_texto !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    return null;
  end if;
  v_id := v_texto::uuid;
  return case when v_id = any (private.sucursales_permitidas()) then v_id end;
exception when others then
  return null;
end;
$$;

-- Las que se ven ahora: las permitidas, reducidas a la elegida en la barra.
create function private.sucursales_visibles()
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select array[f] from (select private.sucursal_filtro() as f) x where f is not null),
    private.sucursales_permitidas()
  )
$$;

-- Dónde se registra lo que no depende de otro registro: la sucursal indicada
-- por la operación (erp.sucursal_origen), la del usuario o la elegida en la barra.
create function private.sucursal_contexto()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    nullif(current_setting('erp.sucursal_origen', true), '')::uuid,
    (select p.sucursal_id from public.perfiles p where p.id = auth.uid() and p.activo),
    private.sucursal_filtro()
  )
$$;

-- Fija la sucursal de origen de la operación en curso y devuelve los datos
-- intactos (para usarla dentro de una expresión).
create function private.con_sucursal_origen(p_datos jsonb, p_sucursal uuid)
returns jsonb
language plpgsql
set search_path = ''
as $$
begin
  perform set_config('erp.sucursal_origen', coalesce(p_sucursal::text, ''), true);
  return p_datos;
end;
$$;

-- Para lecturas por id en funciones SECURITY DEFINER: un registro de otra
-- sucursal se trata como inexistente.
create function private.exigir_registro_visible(p_tabla text, p_id uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_sucursal uuid;
begin
  if auth.uid() is null or p_id is null then
    return;
  end if;
  if p_tabla not in ('membresias', 'traslados_ambulancia', 'alquileres', 'transportes') then
    raise exception 'Historial no disponible.' using errcode = '22023';
  end if;
  execute format('select sucursal_id from public.%I where id = $1', p_tabla) into v_sucursal using p_id;
  if v_sucursal is not null and not (v_sucursal = any (private.sucursales_visibles())) then
    raise exception 'Registro no encontrado.' using errcode = 'P0002';
  end if;
end;
$$;

revoke all on function private.sucursales_permitidas() from public, anon;
revoke all on function private.sucursal_filtro() from public, anon;
revoke all on function private.sucursales_visibles() from public, anon;
revoke all on function private.sucursal_contexto() from public, anon;
revoke all on function private.con_sucursal_origen(jsonb, uuid) from public, anon, authenticated;
revoke all on function private.exigir_registro_visible(text, uuid) from public, anon, authenticated;
-- Las políticas RLS se evalúan con los privilegios del usuario.
grant execute on function private.sucursales_permitidas() to authenticated;
grant execute on function private.sucursal_filtro() to authenticated;
grant execute on function private.sucursales_visibles() to authenticated;
grant execute on function private.sucursal_contexto() to authenticated;

alter table public.sucursales enable row level security;
revoke all on public.sucursales from anon, authenticated;
grant select on public.sucursales to authenticated;
create policy sucursales_select on public.sucursales
for select to authenticated
using (id = any ((select private.sucursales_permitidas())::uuid[]));

-- ---------------------------------------------------------------------------
-- Disparador: asigna la sucursal, impide escribir en otra y mezclar sucursales
--   tg_argv[0]: tabla de la que se toma ('' = contexto; 'asiento', 'contrato'
--               y 'ocupacion' son casos especiales)
--   tg_argv[1]: columna que apunta a esa tabla
--   después, ternas (tabla, columna, etiqueta) que deben ser de la misma sucursal
-- ---------------------------------------------------------------------------

create function private.asignar_sucursal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_fila jsonb := to_jsonb(new);
  v_origen text := tg_argv[0];
  v_columna text := tg_argv[1];
  v_tabla text;
  v_ref uuid;
  v_sucursal uuid;
  v_otra uuid;
  v_sesion boolean := auth.uid() is not null;
  i integer;
begin
  if tg_op = 'UPDATE' then
    if v_sesion and not (old.sucursal_id = any (private.sucursales_visibles())) then
      raise exception 'Este registro pertenece a otra sucursal.' using errcode = '22023';
    end if;
    new.sucursal_id := old.sucursal_id;
    v_sucursal := old.sucursal_id;
    -- Si cambia el registro del que depende, debe seguir en la misma sucursal.
    if v_origen not in ('', 'asiento', 'contrato', 'ocupacion') and v_fila ->> v_columna is not null then
      execute format('select sucursal_id from public.%I where id = $1', v_origen)
        into v_otra using (v_fila ->> v_columna)::uuid;
      if v_otra is distinct from v_sucursal then
        raise exception 'No se puede pasar el registro a otra sucursal.' using errcode = '22023';
      end if;
    end if;
  else
    if v_origen = '' then
      v_sucursal := private.sucursal_contexto();
    elsif v_origen = 'asiento' then
      v_tabla := case v_fila ->> 'origen_tipo'
        when 'cargo' then 'cargos_cliente'
        when 'cobro' then 'cobros_cliente'
        when 'aplicacion' then 'aplicaciones_cobro'
        when 'gasto' then 'gastos'
        when 'pago_gasto' then 'pagos_gasto'
        when 'transferencia' then 'transferencias'
        when 'bien' then 'bienes'
        when 'baja_bien' then 'bienes'
        when 'pago_bien' then 'pagos_bien'
        when 'depreciacion' then 'depreciaciones_bien'
      end;
      if v_tabla is not null then
        execute format('select sucursal_id from public.%I where id = $1', v_tabla)
          into v_sucursal using (v_fila ->> 'origen_id')::uuid;
      end if;
      if v_sucursal is null then
        -- Reverso de un asiento sin registro de origen propio (saldo inicial).
        select a.sucursal_id into v_sucursal
        from public.asientos a
        where a.origen_tipo = new.origen_tipo and a.origen_id = new.origen_id
        order by a.created_at
        limit 1;
      end if;
      if v_sucursal is null then
        v_sucursal := private.sucursal_contexto();
      end if;
    else
      if v_origen = 'contrato' then
        v_tabla := case v_fila ->> 'tipo'
          when 'alquiler' then 'alquileres' when 'transporte' then 'transportes' else 'traslados_ambulancia' end;
        v_ref := coalesce((v_fila ->> 'alquiler_id')::uuid, (v_fila ->> 'transporte_id')::uuid,
                          (v_fila ->> 'traslado_id')::uuid);
      elsif v_origen = 'ocupacion' then
        v_tabla := case v_fila ->> 'recurso_tipo' when 'vehiculo' then 'vehiculos' else 'conductores' end;
        v_ref := (v_fila ->> 'recurso_id')::uuid;
      else
        v_tabla := v_origen;
        v_ref := (v_fila ->> v_columna)::uuid;
      end if;
      execute format('select sucursal_id from public.%I where id = $1', v_tabla) into v_sucursal using v_ref;
    end if;

    -- El propietario de la base (sin sesión) puede indicarla a mano.
    if v_sucursal is null and not v_sesion then
      v_sucursal := new.sucursal_id;
    end if;
    if v_sucursal is null then
      raise exception 'Elija en la barra superior la sucursal donde se registra.' using errcode = '22023';
    end if;
    if v_sesion and not (v_sucursal = any (private.sucursales_visibles())) then
      raise exception 'No puede registrar en otra sucursal.' using errcode = '22023';
    end if;
    new.sucursal_id := v_sucursal;
  end if;

  -- Registros relacionados que deben ser de la misma sucursal.
  i := 2;
  while i + 2 < tg_nargs loop
    if v_fila ->> tg_argv[i + 1] is not null then
      execute format('select sucursal_id from public.%I where id = $1', tg_argv[i])
        into v_otra using (v_fila ->> tg_argv[i + 1])::uuid;
      if v_otra is not null and v_otra <> v_sucursal then
        raise exception '% pertenece a otra sucursal.', tg_argv[i + 2] using errcode = '22023';
      end if;
    end if;
    i := i + 3;
  end loop;

  return new;
end;
$$;

revoke all on function private.asignar_sucursal() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Columna, índice, disparador y política en cada tabla operativa.
-- Los registros existentes pasan a Talanga (valor por omisión al crear la
-- columna; no se disparan los controles de modificación).
-- ---------------------------------------------------------------------------

do $$
declare
  v_talanga uuid := (select id from public.sucursales where codigo = 'talanga');
  v_config record;
begin
  for v_config in
    select * from (values
      -- tabla, argumentos del disparador
      ('clientes', $a$'', ''$a$),
      ('beneficiarios', $a$'', ''$a$),
      ('vehiculos', $a$'', ''$a$),
      ('conductores', $a$'', ''$a$),
      ('empleados', $a$'', ''$a$),
      ('cuentas_dinero', $a$'', ''$a$),
      ('gastos', $a$'', ''$a$),
      ('bienes', $a$'', '', 'vehiculos', 'vehiculo_id', 'El vehículo'$a$),
      ('membresias', $a$'clientes', 'cliente_id'$a$),
      ('traslados_ambulancia', $a$'clientes', 'cliente_id', 'vehiculos', 'vehiculo_id', 'El vehículo', 'conductores', 'conductor_id', 'El conductor', 'membresias', 'membresia_id', 'La membresía', 'beneficiarios', 'beneficiario_id', 'El beneficiario'$a$),
      ('alquileres', $a$'clientes', 'cliente_id', 'vehiculos', 'vehiculo_id', 'El vehículo'$a$),
      ('transportes', $a$'clientes', 'cliente_id', 'vehiculos', 'vehiculo_id', 'El vehículo', 'conductores', 'conductor_id', 'El conductor'$a$),
      ('cargos_cliente', $a$'clientes', 'cliente_id'$a$),
      ('cobros_cliente', $a$'clientes', 'cliente_id', 'cuentas_dinero', 'cuenta_dinero_id', 'La caja o cuenta'$a$),
      ('aplicaciones_cobro', $a$'cobros_cliente', 'cobro_id', 'cargos_cliente', 'cargo_id', 'El cargo'$a$),
      ('periodos_membresia', $a$'membresias', 'membresia_id'$a$),
      ('membresia_beneficiarios', $a$'membresias', 'membresia_id', 'beneficiarios', 'beneficiario_id', 'El beneficiario'$a$),
      ('reservas_beneficio', $a$'traslados_ambulancia', 'traslado_id', 'membresias', 'membresia_id', 'La membresía'$a$),
      ('contratos_membresia', $a$'membresias', 'membresia_id'$a$),
      ('contratos_servicio', $a$'contrato', ''$a$),
      ('cargos_adicionales_alquiler', $a$'alquileres', 'alquiler_id'$a$),
      ('mantenimientos_vehiculo', $a$'vehiculos', 'vehiculo_id'$a$),
      ('ocupaciones_recurso', $a$'ocupacion', ''$a$),
      ('movimientos_dinero', $a$'cuentas_dinero', 'cuenta_dinero_id'$a$),
      ('transferencias', $a$'cuentas_dinero', 'cuenta_origen_id', 'cuentas_dinero', 'cuenta_destino_id', 'La cuenta de destino (las transferencias entre sucursales llegarán en la parte 2)'$a$),
      ('pagos_gasto', $a$'gastos', 'gasto_id', 'cuentas_dinero', 'cuenta_dinero_id', 'La caja o cuenta'$a$),
      ('comprobantes_pago', $a$'pagos_gasto', 'pago_gasto_id'$a$),
      ('gastos_servicio', $a$'gastos', 'gasto_id', 'membresias', 'membresia_id', 'El servicio', 'alquileres', 'alquiler_id', 'El servicio', 'transportes', 'transporte_id', 'El servicio', 'traslados_ambulancia', 'traslado_id', 'El servicio'$a$),
      ('gastos_personal', $a$'gastos', 'gasto_id', 'empleados', 'empleado_id', 'El empleado', 'conductores', 'conductor_id', 'El conductor'$a$),
      ('pagos_bien', $a$'bienes', 'bien_id', 'cuentas_dinero', 'cuenta_dinero_id', 'La caja o cuenta'$a$),
      ('depreciaciones_bien', $a$'bienes', 'bien_id'$a$),
      ('asientos', $a$'asiento', ''$a$),
      ('lineas_asiento', $a$'asientos', 'asiento_id'$a$)
    ) as t(tabla, argumentos)
  loop
    execute format(
      'alter table public.%I add column sucursal_id uuid not null default %L references public.sucursales (id) on delete restrict',
      v_config.tabla, v_talanga);
    execute format('alter table public.%I alter column sucursal_id drop default', v_config.tabla);
    execute format('create index %I on public.%I (sucursal_id)', v_config.tabla || '_sucursal_idx', v_config.tabla);
    execute format(
      'create trigger asignar_sucursal before insert or update on public.%I for each row execute function private.asignar_sucursal(%s)',
      v_config.tabla, v_config.argumentos);
    execute format(
      'create policy %I on public.%I as restrictive for all to authenticated using (sucursal_id = any ((select private.sucursales_visibles())::uuid[])) with check (sucursal_id = any ((select private.sucursales_visibles())::uuid[]))',
      v_config.tabla || '_sucursal', v_config.tabla);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Vistas privadas filtradas, para las funciones SECURITY DEFINER
-- (que no pasan por la RLS)
-- ---------------------------------------------------------------------------

create view private.asientos_visibles as
  select * from public.asientos where sucursal_id = any ((select private.sucursales_visibles())::uuid[]);
create view private.movimientos_visibles as
  select * from public.movimientos_dinero where sucursal_id = any ((select private.sucursales_visibles())::uuid[]);
create view private.cuentas_dinero_visibles as
  select * from public.cuentas_dinero where sucursal_id = any ((select private.sucursales_visibles())::uuid[]);
create view private.saldos_cargos_visibles as
  select s.* from public.saldos_cargos s
  where s.id in (select c.id from public.cargos_cliente c where c.sucursal_id = any ((select private.sucursales_visibles())::uuid[]));
create view private.saldos_gastos_visibles as
  select s.* from public.saldos_gastos s
  where s.id in (select g.id from public.gastos g where g.sucursal_id = any ((select private.sucursales_visibles())::uuid[]));
create view private.saldos_cobros_visibles as
  select s.* from public.saldos_cobros s
  where s.id in (select c.id from public.cobros_cliente c where c.sucursal_id = any ((select private.sucursales_visibles())::uuid[]));
create view private.saldos_bienes_visibles as
  select s.* from public.saldos_bienes s
  where s.id in (select b.id from public.bienes b where b.sucursal_id = any ((select private.sucursales_visibles())::uuid[]));

revoke all on private.asientos_visibles, private.movimientos_visibles, private.cuentas_dinero_visibles,
  private.saldos_cargos_visibles, private.saldos_gastos_visibles, private.saldos_cobros_visibles,
  private.saldos_bienes_visibles from public, anon, authenticated;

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

-- Informes y estados financieros: solo las sucursales visibles.
select private.parchear_funcion('private.lineas_resultado(date,date)',
  'from public\.asientos x', 'from private.asientos_visibles x', 1);
select private.parchear_funcion('private.saldos_al(date)',
  'join public\.asientos x', 'join private.asientos_visibles x', 1);
select private.parchear_funcion('public.reporte_caja(date,date)',
  'from public\.cuentas_dinero cd', 'from private.cuentas_dinero_visibles cd', 1);
select private.parchear_funcion('public.reporte_movimientos(uuid,date,date)',
  'public\.movimientos_dinero', 'private.movimientos_visibles', 2);
select private.parchear_funcion('public.reporte_resumen(date,date)',
  'public\.movimientos_dinero', 'private.movimientos_visibles', 2);
select private.parchear_funcion('public.reporte_resumen(date,date)',
  'public\.saldos_cargos', 'private.saldos_cargos_visibles', 2);
select private.parchear_funcion('public.reporte_resumen(date,date)',
  'public\.saldos_gastos', 'private.saldos_gastos_visibles', 2);
select private.parchear_funcion('public.reporte_resumen(date,date)',
  'public\.saldos_cobros', 'private.saldos_cobros_visibles', 1);
select private.parchear_funcion('public.comprobaciones_financieras(date)',
  'from public\.asientos x', 'from private.asientos_visibles x', 1);
select private.parchear_funcion('public.comprobaciones_financieras(date)',
  'public\.movimientos_dinero', 'private.movimientos_visibles', 3);
select private.parchear_funcion('public.comprobaciones_financieras(date)',
  'public\.saldos_cargos', 'private.saldos_cargos_visibles', 3);
select private.parchear_funcion('public.comprobaciones_financieras(date)',
  'public\.saldos_gastos', 'private.saldos_gastos_visibles', 3);
select private.parchear_funcion('public.comprobaciones_financieras(date)',
  'public\.saldos_cobros', 'private.saldos_cobros_visibles', 3);
select private.parchear_funcion('public.comprobaciones_financieras(date)',
  'public\.saldos_bienes', 'private.saldos_bienes_visibles', 1);

-- Procesos masivos: solo lo de las sucursales visibles.
select private.parchear_funcion('public.actualizar_mensualidades(uuid,uuid)',
  'from public\.membresias m\s+where ',
  'from public.membresias m where m.sucursal_id = any ((select private.sucursales_visibles())::uuid[]) and ', 1);
select private.parchear_funcion('public.actualizar_depreciaciones()',
  'select id from public\.bienes\s+where ',
  'select id from public.bienes where sucursal_id = any ((select private.sucursales_visibles())::uuid[]) and ', 1);

-- Selectores de vehículos y conductores: solo los de las sucursales visibles.
select private.parchear_funcion(
  'public.disponibilidad_recursos(public.actividad,timestamptz,timestamptz,public.origen_ocupacion,uuid)',
  'where v\.activo', 'where v.sucursal_id = any ((select private.sucursales_visibles())::uuid[]) and v.activo', 1);
select private.parchear_funcion(
  'public.disponibilidad_recursos(public.actividad,timestamptz,timestamptz,public.origen_ocupacion,uuid)',
  'where c\.activo', 'where c.sucursal_id = any ((select private.sucursales_visibles())::uuid[]) and c.activo', 1);
select private.parchear_funcion('public.recursos_disponibles(timestamptz,integer,uuid)',
  'where v\.activo', 'where v.sucursal_id = any ((select private.sucursales_visibles())::uuid[]) and v.activo', 1);
select private.parchear_funcion('public.recursos_disponibles(timestamptz,integer,uuid)',
  'where c\.activo', 'where c.sucursal_id = any ((select private.sucursales_visibles())::uuid[]) and c.activo', 1);

-- Lecturas por id: un registro de otra sucursal no se encuentra.
select private.parchear_funcion('public.avisos_traslado(uuid)',
  'perform private\.exigir_rol\(''administrador'', ''operador'', ''finanzas''\);',
  'perform private.exigir_rol(''administrador'', ''operador'', ''finanzas''); perform private.exigir_registro_visible(''traslados_ambulancia'', p_traslado_id);', 1);
select private.parchear_funcion('public.avisos_operacion(public.origen_ocupacion,uuid)',
  'perform private\.exigir_rol\(''administrador'', ''operador'', ''finanzas''\);',
  'perform private.exigir_rol(''administrador'', ''operador'', ''finanzas''); perform private.exigir_registro_visible(case p_origen_tipo when ''traslado'' then ''traslados_ambulancia'' when ''alquiler'' then ''alquileres'' else ''transportes'' end, p_origen_id);', 1);
select private.parchear_funcion('public.historial_traslado(uuid)',
  'perform private\.exigir_rol\(''administrador'', ''operador'', ''finanzas''\);',
  'perform private.exigir_rol(''administrador'', ''operador'', ''finanzas''); perform private.exigir_registro_visible(''traslados_ambulancia'', p_traslado_id);', 1);
select private.parchear_funcion('public.historial_membresia(uuid)',
  'perform private\.exigir_rol\(''administrador'', ''operador'', ''finanzas''\);',
  'perform private.exigir_rol(''administrador'', ''operador'', ''finanzas''); perform private.exigir_registro_visible(''membresias'', p_membresia_id);', 1);
select private.parchear_funcion('public.historial_operacion(text,uuid)',
  'perform private\.exigir_rol\(''administrador'', ''operador'', ''finanzas''\);',
  'perform private.exigir_rol(''administrador'', ''operador'', ''finanzas''); perform private.exigir_registro_visible(p_entidad, p_registro_id);', 1);
select private.parchear_funcion('public.prever_cobertura(uuid,uuid,timestamptz)',
  'perform private\.exigir_rol\(''administrador'', ''operador'', ''finanzas''\);',
  'perform private.exigir_rol(''administrador'', ''operador'', ''finanzas''); perform private.exigir_registro_visible(''membresias'', p_membresia_id);', 1);
select private.parchear_funcion('public.consultar_cobertura(uuid,uuid,date)',
  'perform private\.exigir_rol\(''administrador'', ''operador'', ''finanzas''\);',
  'perform private.exigir_rol(''administrador'', ''operador'', ''finanzas''); perform private.exigir_registro_visible(''membresias'', p_membresia_id);', 1);

-- Lo creado dentro de una operación va a la sucursal de lo que la origina,
-- no a la elegida en la barra.
select private.parchear_funcion('public.registrar_apertura(uuid,uuid,date,numeric)',
  'v_asiento := private\.registrar_asiento\(',
  'perform set_config(''erp.sucursal_origen'', (select cd.sucursal_id::text from public.cuentas_dinero cd where cd.id = p_cuenta_dinero_id), true); v_asiento := private.registrar_asiento(', 1);
select private.parchear_funcion(
  'private.registrar_gasto_servicio_base(uuid,uuid,uuid,public.actividad,date,date,text,numeric,text,jsonb,text,uuid)',
  'v_id := private\.registrar_gasto_base\(',
  'if p_tipo is not null then perform set_config(''erp.sucursal_origen'', coalesce(case p_tipo when ''membresia'' then (select x.sucursal_id::text from public.membresias x where x.id = p_servicio_id) when ''alquiler'' then (select x.sucursal_id::text from public.alquileres x where x.id = p_servicio_id) when ''transporte'' then (select x.sucursal_id::text from public.transportes x where x.id = p_servicio_id) when ''traslado'' then (select x.sucursal_id::text from public.traslados_ambulancia x where x.id = p_servicio_id) end, ''''), true); end if; v_id := private.registrar_gasto_base(', 1);
select private.parchear_funcion(
  'private.registrar_gasto_personal_base(uuid,uuid,uuid,public.actividad,date,date,text,numeric,text,jsonb,text,uuid,uuid,uuid)',
  'v_id:=private\.registrar_gasto_servicio_base\(',
  'if p_servicio_id is null and num_nonnulls(p_empleado_id, p_conductor_id) > 0 then perform set_config(''erp.sucursal_origen'', coalesce((select x.sucursal_id::text from public.empleados x where x.id = p_empleado_id), (select x.sucursal_id::text from public.conductores x where x.id = p_conductor_id), ''''), true); end if; v_id:=private.registrar_gasto_servicio_base(', 1);
select private.parchear_funcion(
  'public.registrar_membresia_completa(uuid,uuid,jsonb,uuid,date,uuid[],jsonb,boolean,jsonb)',
  '-- Beneficiarios nuevos\.',
  'perform set_config(''erp.sucursal_origen'', v_cliente.sucursal_id::text, true); -- Beneficiarios nuevos.', 1);
select private.parchear_funcion(
  'public.registrar_membresia_completa(uuid,uuid,jsonb,uuid,date,uuid[],jsonb,boolean,jsonb)',
  'from public\.beneficiarios\s+where activo and',
  'from public.beneficiarios where sucursal_id = v_cliente.sucursal_id and activo and', 1);
select private.parchear_funcion('public.agregar_beneficiario_nuevo_membresia(uuid,uuid,jsonb)',
  'private\.crear_beneficiario\(p_beneficiario\)',
  'private.crear_beneficiario(private.con_sucursal_origen(p_beneficiario, (select x.sucursal_id from public.membresias x where x.id = p_membresia_id)))', 1);

drop function private.parchear_funcion(regprocedure, text, text, integer);

-- ---------------------------------------------------------------------------
-- Sucursal de un usuario (solo desarrollador activo)
-- ---------------------------------------------------------------------------

create function public.asignar_sucursal_usuario(p_id uuid, p_sucursal_id uuid, p_motivo text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := auth.uid();
  v_antes public.perfiles;
  v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
begin
  if v_actor is null or not private.es_desarrollador() then
    raise exception 'Solo el desarrollador puede cambiar la sucursal de los usuarios.' using errcode = '42501';
  end if;
  if v_motivo is not null and length(v_motivo) > 300 then
    raise exception 'El motivo admite como máximo 300 caracteres.' using errcode = '22023';
  end if;
  select * into v_antes from public.perfiles where id = p_id for update;
  if not found then
    raise exception 'Perfil no encontrado.' using errcode = 'P0002';
  end if;
  if v_antes.es_desarrollador and p_sucursal_id is not null then
    raise exception 'La cuenta de desarrollador siempre ve todas las sucursales.' using errcode = '22023';
  end if;
  if p_sucursal_id is not null and not exists (select 1 from public.sucursales where id = p_sucursal_id and activo) then
    raise exception 'Sucursal no encontrada.' using errcode = '22023';
  end if;
  if p_sucursal_id is not distinct from v_antes.sucursal_id then
    return;
  end if;

  update public.perfiles set sucursal_id = p_sucursal_id where id = p_id;

  insert into public.bitacora (actor_id, entidad, registro_id, accion, motivo, antes, despues)
  values (v_actor, 'perfiles', p_id, 'asignar_sucursal_usuario', v_motivo,
    jsonb_build_object('sucursal_id', v_antes.sucursal_id),
    jsonb_build_object('sucursal_id', p_sucursal_id));
end;
$$;

revoke all on function public.asignar_sucursal_usuario(uuid, uuid, text) from public, anon;
grant execute on function public.asignar_sucursal_usuario(uuid, uuid, text) to authenticated;

-- Descuentos a clientes (2026-11-12). Datos ficticios, sin persistencia:
-- se ejecuta en desarrollo dentro de BEGIN/ROLLBACK (SQL Editor).
-- Requiere aplicadas 20261112150000_descuentos_origen y 20261112150100_descuentos.
begin;
set local statement_timeout = '60s';

do $$
declare u uuid; r text; v_talanga uuid := (select id from public.sucursales where codigo = 'talanga');
begin
  foreach r in array array['administrador', 'operador'] loop
    u := gen_random_uuid();
    insert into auth.users (id, email) values (u, u::text || '@example.invalid');
    update public.perfiles set rol = r::public.rol_usuario, activo = true, sucursal_id = v_talanga where id = u;
    perform set_config('prueba.' || r, u::text, true);
  end loop;
end $$;

set local role authenticated;

do $$
declare
  hoy date := (now() at time zone 'America/Tegucigalpa')::date;
  n integer := 0;
  cuenta uuid; veh uuid; con uuid;
  c1 uuid; c2 uuid; c3 uuid; c4 uuid;
  t uuid; t2 uuid; cargo uuid; cargo2 uuid; d uuid; d2 uuid; k uuid := gen_random_uuid();
  plan uuid; ben uuid; m uuid; cuotas integer;
  r jsonb;
begin
  perform set_config('request.jwt.claim.sub', current_setting('prueba.administrador'), true);
  assert (select tipo = 'ingreso' from public.cuentas_contables where codigo = '4900'), 'cuenta 4900'; n := n + 1;

  insert into public.cuentas_dinero (nombre, tipo) values ('Caja ficticia descuentos', 'caja') returning id into cuenta;
  insert into public.vehiculos (codigo, tipo) values ('DESC-' || upper(left(gen_random_uuid()::text, 8)), 'mixto') returning id into veh;
  insert into public.conductores (nombre) values ('Conductor ficticio') returning id into con;
  insert into public.clientes (nombre) values ('Cliente ficticio 1') returning id into c1;
  insert into public.clientes (nombre) values ('Cliente ficticio 2') returning id into c2;
  insert into public.clientes (nombre) values ('Cliente ficticio 3') returning id into c3;
  insert into public.clientes (nombre) values ('Cliente ficticio 4') returning id into c4;

  -- 1. Descuento pactado en un transporte: se aplica al completar.
  t := public.registrar_transporte(gen_random_uuid(), c1, now() + interval '1 hour', 60, 'Origen', 'Destino',
    null, 1000, null, veh, con, true);
  perform set_config('request.jwt.claim.sub', current_setting('prueba.operador'), true);
  begin
    perform public.pactar_descuento('transporte', t, 'porcentaje', 10, 'Cliente frecuente');
    raise exception 'El operador pactó un descuento';
  exception when sqlstate '42501' then null; end;
  n := n + 1;
  perform set_config('request.jwt.claim.sub', current_setting('prueba.administrador'), true);
  begin
    perform public.pactar_descuento('transporte', t, 'monto', 2000, 'Excesivo');
    raise exception 'Permitió un descuento mayor que el precio';
  exception when sqlstate '22023' then null; end;
  n := n + 1;
  begin
    perform public.pactar_descuento('transporte', t, 'porcentaje', 101, 'Excesivo');
    raise exception 'Permitió más de 100 %%';
  exception when sqlstate '22023' then null; end;
  n := n + 1;
  begin
    perform public.pactar_descuento('transporte', t, 'monto', 50, '  ');
    raise exception 'Permitió descuento sin motivo';
  exception when sqlstate '22023' then null; end;
  n := n + 1;
  perform public.pactar_descuento('transporte', t, 'porcentaje', 10, 'Cliente frecuente');
  assert (select descuento_tipo = 'porcentaje' and descuento_valor = 10 from public.transportes where id = t), 'pactado guardado'; n := n + 1;
  assert not exists (select 1 from public.descuentos_cargo d join public.cargos_cliente c on c.id = d.cargo_id where c.origen_id = t),
    'sin cargo todavía no hay descuento'; n := n + 1;

  perform public.iniciar_transporte(t, 1000, null);
  r := public.finalizar_transporte(t, 1050, 'Sin novedad', null);
  cargo := (r ->> 'cargo_id')::uuid;
  assert (select monto = 1000 and descontado = 100 and pendiente = 900 from public.saldos_cargos where id = cargo), 'cargo bruto y pendiente neto'; n := n + 1;
  assert (select count(*) = 1 and bool_and(origen = 'pactado' and porcentaje = 10 and monto = 100)
          from public.descuentos_cargo where cargo_id = cargo), 'descuento pactado único'; n := n + 1;
  assert (select bool_and(x.actividad = 'transportes')
            and sum(l.debe) filter (where cc.codigo = '4900') = 100
            and sum(l.haber) filter (where cc.codigo = '1200') = 100
          from public.descuentos_cargo dc
          join public.asientos x on x.origen_tipo = 'descuento' and x.origen_id = dc.id
          join public.lineas_asiento l on l.asiento_id = x.id
          join public.cuentas_contables cc on cc.id = l.cuenta_contable_id
          where dc.cargo_id = cargo), 'asiento D 4900 / H 1200'; n := n + 1;
  begin
    perform public.pactar_descuento('transporte', t, 'monto', 50, 'Tarde');
    raise exception 'Permitió pactar con el servicio cerrado';
  exception when sqlstate '22023' then null; end;
  n := n + 1;

  -- 2. Descuento posterior sobre lo pendiente de un cargo administrativo.
  cargo2 := public.registrar_cargo(gen_random_uuid(), c2, '4400', 'Cargo ficticio', hoy, null, 1500);
  perform public.registrar_cobro_automatico(gen_random_uuid(), c2, cuenta, hoy, 'efectivo', null, 500);
  assert (select pendiente = 1000 from public.saldos_cargos where id = cargo2), 'abono aplicado'; n := n + 1;
  d := public.otorgar_descuento(k, cargo2, 'porcentaje', 20, 'Acuerdo comercial');
  assert (select monto = 300 and origen = 'posterior' and fecha = hoy from public.descuentos_cargo where id = d), '20 %% del cargo'; n := n + 1;
  assert (select pendiente = 700 and aplicado = 500 and descontado = 300 from public.saldos_cargos where id = cargo2), 'pendiente tras descuento'; n := n + 1;
  assert public.otorgar_descuento(k, cargo2, 'porcentaje', 20, 'Acuerdo comercial') = d, 'reintento idempotente'; n := n + 1;
  assert (select count(*) = 1 from public.descuentos_cargo where cargo_id = cargo2), 'sin duplicado'; n := n + 1;
  begin
    perform public.otorgar_descuento(gen_random_uuid(), cargo2, 'monto', 800, 'Excesivo');
    raise exception 'Permitió descontar más de lo pendiente';
  exception when sqlstate '22023' then null; end;
  n := n + 1;
  perform set_config('request.jwt.claim.sub', current_setting('prueba.operador'), true);
  begin
    perform public.otorgar_descuento(gen_random_uuid(), cargo2, 'monto', 10, 'Operador');
    raise exception 'El operador otorgó un descuento';
  exception when sqlstate '42501' then null; end;
  n := n + 1;
  assert (select count(*) = 1 from public.descuentos_cargo where cargo_id = cargo2), 'el operador lee los descuentos'; n := n + 1;
  perform set_config('request.jwt.claim.sub', current_setting('prueba.administrador'), true);
  -- Un cobro posterior no puede cubrir lo descontado: el sobrante queda a favor.
  perform public.registrar_cobro_automatico(gen_random_uuid(), c2, cuenta, hoy, 'efectivo', null, 1000);
  assert (select pendiente = 0 and aplicado = 1200 from public.saldos_cargos where id = cargo2), 'cobro hasta el neto'; n := n + 1;
  assert (select saldo_a_favor = 300 from public.saldos_clientes where cliente_id = c2), 'sobrante a favor'; n := n + 1;

  -- 3. Reverso y anulación.
  cargo := public.registrar_cargo(gen_random_uuid(), c3, '4300', 'Cargo ficticio 3', hoy, null, 800);
  d := public.otorgar_descuento(gen_random_uuid(), cargo, 'monto', 100, 'Prueba');
  d2 := public.otorgar_descuento(gen_random_uuid(), cargo, 'monto', 50, 'Prueba 2');
  perform public.reversar_descuento(d, 'Error de captura');
  assert (select pendiente = 750 from public.saldos_cargos where id = cargo), 'reverso devuelve el pendiente'; n := n + 1;
  assert (select count(*) = 2 from public.asientos where origen_tipo = 'descuento' and origen_id = d), 'asiento espejo'; n := n + 1;
  begin
    perform public.reversar_descuento(d, 'Otra vez');
    raise exception 'Reversó dos veces';
  exception when sqlstate '22023' then null; end;
  n := n + 1;
  perform public.anular_cargo(cargo, 'Cargo equivocado');
  assert (select estado = 'reversada' from public.descuentos_cargo where id = d2), 'anular reversa descuentos'; n := n + 1;
  assert (select estado = 'reversado' from public.asientos where origen_tipo = 'descuento' and origen_id = d2 and evento = 'registro'),
    'asiento del descuento reversado'; n := n + 1;

  -- 4. Anticipo limitado al neto tras el descuento pactado.
  perform public.registrar_cobro_automatico(gen_random_uuid(), c4, cuenta, hoy, 'efectivo', null, 1000);
  t2 := public.registrar_transporte(gen_random_uuid(), c4, now() + interval '3 hours', 60, 'Origen', 'Destino',
    null, 1000, null, veh, con, true);
  perform public.pactar_descuento('transporte', t2, 'monto', 250, 'Promoción');
  perform public.iniciar_transporte(t2, 1050, null);
  r := public.finalizar_transporte(t2, 1100, 'Sin novedad', 1000);
  cargo := (r ->> 'cargo_id')::uuid;
  assert (select descontado = 250 and aplicado = 750 and pendiente = 0 from public.saldos_cargos where id = cargo), 'anticipo hasta el neto'; n := n + 1;
  assert (select saldo_a_favor = 250 from public.saldos_clientes where cliente_id = c4), 'resto del anticipo a favor'; n := n + 1;

  -- 5. Membresía: descuento por cuota, también a las cuotas ya emitidas.
  insert into public.planes (nombre, precio_mensual, cupo_mensual, modalidad_cupo, dias_gracia)
  values ('Plan ficticio ' || left(gen_random_uuid()::text, 8), 300, 2, 'compartido', 5) returning id into plan;
  insert into public.beneficiarios (nombre) values ('Beneficiario ficticio') returning id into ben;
  m := public.registrar_membresia(gen_random_uuid(), c1, plan, hoy - 40, array[ben], null);
  cuotas := public.pactar_descuento('membresia', m, 'monto', 50, 'Descuento de temporada', true);
  assert cuotas = (select count(*) from public.periodos_membresia where membresia_id = m) and cuotas >= 2, 'cuotas emitidas descontadas'; n := n + 1;
  assert (select bool_and(sp.pendiente = 250) from public.saldos_periodos sp where sp.membresia_id = m), 'cada cuota a 250'; n := n + 1;
  assert (select actividad = 'ambulancias' from public.asientos x join public.descuentos_cargo dc on dc.id = x.origen_id
          join public.periodos_membresia p on p.cargo_id = dc.cargo_id where p.membresia_id = m limit 1), 'actividad de la membresía'; n := n + 1;
  assert public.pactar_descuento('membresia', m, 'monto', 50, 'Repetido', true) = 0, 'no repite en cuotas ya descontadas'; n := n + 1;
  perform set_config('prueba.membresia', m::text, true);

  -- 6. Informe de ingresos: la línea del descuento lleva el cliente y resta.
  assert (select bool_and(importe < 0 and cliente_id is not null)
          from public.reporte_ingresos(hoy - 60, hoy, null) where cuenta_codigo = '4900'), 'reporte de ingresos'; n := n + 1;

  -- 7. Cuadre: Cuentas por cobrar del libro = pendientes de los cargos de prueba.
  assert (select coalesce(sum(l.debe - l.haber), 0) from public.lineas_asiento l
          join public.cuentas_contables cc on cc.id = l.cuenta_contable_id and cc.codigo = '1200'
          join public.asientos x on x.id = l.asiento_id
          where x.origen_id in (
            select id from public.cargos_cliente where cliente_id in (c1, c2, c3, c4)
            union select id from public.aplicaciones_cobro where cliente_id in (c1, c2, c3, c4)
            union select id from public.descuentos_cargo where cliente_id in (c1, c2, c3, c4)))
       = (select coalesce(sum(pendiente), 0) from public.saldos_cargos where cliente_id in (c1, c2, c3, c4)),
    'CxC del libro = pendientes'; n := n + 1;

  raise notice 'Descuentos (como usuarios): % comprobaciones correctas', n;
end $$;

-- Cuota emitida después de pactar (generación de mensualidades) y morosidad.
reset role;
do $$
declare v_m public.membresias; v_cargo uuid; n integer := 0;
begin
  perform set_config('request.jwt.claim.sub', current_setting('prueba.administrador'), true);
  select * into v_m from public.membresias where id = current_setting('prueba.membresia')::uuid;
  perform private.generar_periodo(v_m);
  select p.cargo_id into v_cargo from public.periodos_membresia p where p.membresia_id = v_m.id and p.inicio = v_m.proxima_renovacion;
  assert (select descontado = 50 and pendiente = 250 from public.saldos_cargos where id = v_cargo), 'cuota nueva con descuento pactado'; n := n + 1;

  -- Una membresía cuyas cuotas quedan saldadas por descuento no está en mora.
  perform public.pactar_descuento('membresia', v_m.id, 'porcentaje', 100, 'Cortesía', false);
  perform public.otorgar_descuento(gen_random_uuid(), p.cargo_id, 'monto', 250, 'Cortesía')
  from public.periodos_membresia p where p.membresia_id = v_m.id;
  assert private.inicio_morosidad(v_m.id, (now() at time zone 'America/Tegucigalpa')::date + 365) is null, 'sin mora por lo descontado'; n := n + 1;
  raise notice 'Descuentos (procesos internos): % comprobaciones correctas', n;
end $$;

rollback;

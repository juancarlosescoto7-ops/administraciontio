-- Corrige public.reporte_caja tras 20261108120000_sucursales.
--
-- Agrupa por cd.id y muestra cd.nombre: PostgreSQL lo admite porque cd.id es
-- la clave primaria de la tabla, pero no sobre una vista. Se vuelve a leer la
-- tabla public.cuentas_dinero y el filtro de sucursal pasa a un WHERE.
-- La vista private.cuentas_dinero_visibles deja de usarse y se elimina.

do $$
declare
  v_definicion text := pg_get_functiondef('public.reporte_caja(date,date)'::regprocedure);
begin
  if (select count(*) from regexp_matches(v_definicion, 'from private\.cuentas_dinero_visibles cd', 'g')) <> 1
     or (select count(*) from regexp_matches(v_definicion, 'group by cd\.id', 'g')) <> 1 then
    raise exception 'public.reporte_caja no tiene la forma esperada; revise antes de aplicar.';
  end if;
  v_definicion := replace(v_definicion, 'from private.cuentas_dinero_visibles cd', 'from public.cuentas_dinero cd');
  v_definicion := replace(v_definicion, 'group by cd.id',
    'where cd.sucursal_id = any ((select private.sucursales_visibles())::uuid[])' || chr(10) || '  group by cd.id');
  execute v_definicion;
end;
$$;

drop view private.cuentas_dinero_visibles;

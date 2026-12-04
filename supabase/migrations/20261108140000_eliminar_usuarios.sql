-- Eliminar usuarios desde la aplicación (solicitado el 2026-11-08).
--
-- * public.eliminar_usuario: solo la cuenta de desarrollador activa. Borra el
--   perfil y la cuenta de Auth (sus identidades y sesiones caen en cascada
--   dentro de auth), con motivo obligatorio y registro en la bitácora.
-- * No se puede eliminar la propia cuenta, una cuenta de desarrollador ni el
--   último administrador activo.
-- * Todas las referencias a public.perfiles (creado_por, actor_id, …) son
--   RESTRICT / NO ACTION: si el usuario ya registró operaciones o cambios, el
--   borrado se rechaza y debe desactivarse en su lugar. Así nunca se pierde
--   el historial ni la autoría de un movimiento.

create function public.eliminar_usuario(
  p_id uuid,
  p_motivo text
)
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
    raise exception 'Solo el desarrollador puede eliminar usuarios.'
      using errcode = '42501';
  end if;
  if v_motivo is null then
    raise exception 'Indique el motivo de la eliminación.' using errcode = '22023';
  end if;
  if length(v_motivo) > 300 then
    raise exception 'El motivo admite como máximo 300 caracteres.' using errcode = '22023';
  end if;
  if p_id = v_actor then
    raise exception 'No puede eliminar su propia cuenta.' using errcode = '42501';
  end if;

  select * into v_antes from public.perfiles where id = p_id for update;
  if not found then
    raise exception 'Perfil no encontrado.' using errcode = 'P0002';
  end if;
  if v_antes.es_desarrollador then
    raise exception 'La cuenta de desarrollador solo se elimina desde la base de datos.'
      using errcode = '42501';
  end if;
  if v_antes.rol = 'administrador' and v_antes.activo and not exists (
    select 1 from public.perfiles p
    where p.rol = 'administrador' and p.activo and p.id <> p_id
  ) then
    raise exception 'No se puede eliminar el último administrador activo.' using errcode = '42501';
  end if;

  begin
    delete from public.perfiles where id = p_id;
    delete from auth.users where id = p_id;
  exception when foreign_key_violation then
    raise exception 'Este usuario ya registró operaciones o cambios y eliminarlo borraría su autoría. Desactívelo en su lugar.'
      using errcode = '23503';
  end;

  insert into public.bitacora (actor_id, entidad, registro_id, accion, motivo, antes, despues)
  values (
    v_actor,
    'perfiles',
    p_id,
    'eliminar_usuario',
    v_motivo,
    jsonb_build_object(
      'nombre', v_antes.nombre, 'correo', v_antes.correo, 'rol', v_antes.rol,
      'activo', v_antes.activo, 'sucursal_id', v_antes.sucursal_id,
      'permisos_denegados', to_jsonb(v_antes.permisos_denegados)
    ),
    null
  );
end;
$$;

revoke all on function public.eliminar_usuario(uuid, text) from public, anon;
grant execute on function public.eliminar_usuario(uuid, text) to authenticated;

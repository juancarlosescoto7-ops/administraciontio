import Link from "next/link";
import { Suspense } from "react";
import { presentarAcceso } from "@/lib/auth/acceso";
import { ETIQUETAS_ROL, puedeAdministrarUsuarios } from "@/lib/auth/roles";
import { requerirUsuario } from "@/lib/auth/sesion";
import { formatearFechaHora } from "@/lib/formato";
import { createClient } from "@/lib/supabase/server";
import { Cargando, Encabezado, InsigniaEstado, SinPermiso } from "@/components/encabezado";
import { Notificacion } from "@/components/notificacion";

type PropsUsuarios = PageProps<"/configuracion/usuarios">;

export default function PaginaUsuarios({ searchParams }: PropsUsuarios) {
  return (
    <Suspense fallback={<Cargando />}>
      <ContenidoUsuarios searchParams={searchParams} />
    </Suspense>
  );
}

async function ContenidoUsuarios({ searchParams }: Pick<PropsUsuarios, "searchParams">) {
  const usuario = await requerirUsuario();
  const { eliminado } = await searchParams;
  if (!puedeAdministrarUsuarios(usuario)) {
    return (
      <>
        <Encabezado titulo="Usuarios" />
        <SinPermiso mensaje="Solo el administrador gestiona los usuarios." />
      </>
    );
  }

  const supabase = await createClient();
  const { data: perfiles, error } = await supabase
    .from("perfiles")
    .select("id, nombre, correo, rol, activo, es_desarrollador, created_at, sucursal_id, sucursal:sucursales(nombre)")
    .order("activo", { ascending: false })
    .order("nombre");

  return (
    <>
      <Encabezado
        titulo="Usuarios"
        descripcion="Perfiles internos y roles. Sin registro público: las cuentas se crean en Supabase."
      />

      <div className="aviso aviso-advertencia mb-4 text-sm">
        <p className="font-medium">Para agregar un usuario</p>
        <ul className="mt-1 list-disc pl-5">
          <li>
            Con nombre de usuario (sin correo): lo crea el desarrollador desde la base de datos y entra escribiendo su
            usuario en «Usuario o correo».
          </li>
          <li>
            Con correo: en Supabase Dashboard › Authentication › Users, use «Add user». Aparecerá aquí como inactivo,
            con rol Operador; ábralo, asigne el rol, márquelo como activo e indique el motivo.
          </li>
          {usuario.esDesarrollador && <li>Los módulos y funciones de cada usuario se encienden o apagan en Permisos.</li>}
          {usuario.esDesarrollador && (
            <li>Para eliminar un usuario, ábralo: solo se puede si nunca registró operaciones; si no, desactívelo.</li>
          )}
        </ul>
      </div>

      {eliminado === "1" && <Notificacion mensaje="Usuario eliminado." />}

      {error ? (
        <p role="alert" className="aviso aviso-error">
          No se pudo cargar el listado de usuarios.
        </p>
      ) : (
        <ul className="flex flex-col gap-2">
          {(perfiles ?? []).map((perfil) => (
            <li key={perfil.id}>
              <Link
                href={`/configuracion/usuarios/${perfil.id}`}
                className="tarjeta tarjeta-enlace flex flex-col gap-1 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <span className="flex min-w-0 flex-col">
                  <span className="font-medium break-words">
                    {perfil.nombre}
                    {perfil.id === usuario.id && <span className="texto-tenue"> (usted)</span>}
                  </span>
                  <span className="text-sm texto-tenue break-all">{presentarAcceso(perfil.correo) ?? "Sin usuario"}</span>
                </span>
                <span className="flex flex-wrap items-center gap-2 text-sm">
                  <span>{ETIQUETAS_ROL[perfil.rol]} · {perfil.sucursal?.nombre ?? (perfil.sucursal_id ? "Otra sucursal" : "Todas las sucursales")}</span>
                  {perfil.es_desarrollador && <span className="insignia insignia-info">Desarrollador</span>}
                  <InsigniaEstado activo={perfil.activo} />
                  <span className="texto-tenue">Alta: {formatearFechaHora(perfil.created_at)}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

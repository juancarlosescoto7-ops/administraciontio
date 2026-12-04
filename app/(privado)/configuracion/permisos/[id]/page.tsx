import { notFound } from "next/navigation";
import { Suspense } from "react";
import { presentarAcceso } from "@/lib/auth/acceso";
import { etiquetaPermiso, MODULOS, RUTA_PERMISOS } from "@/lib/auth/permisos";
import { ETIQUETAS_ROL, rolPermiteFuncion } from "@/lib/auth/roles";
import { requerirUsuario } from "@/lib/auth/sesion";
import { esUuid } from "@/lib/catalogos/presentacion";
import { formatearFechaHora } from "@/lib/formato";
import { asignarSucursal, guardarPermisos } from "@/lib/permisos/acciones";
import { createClient } from "@/lib/supabase/server";
import type { Json } from "@/lib/supabase/tipos-bd";
import { Cargando, Encabezado, InsigniaEstado, SinPermiso } from "@/components/encabezado";
import { Notificacion } from "@/components/notificacion";
import { EditorPermisos } from "@/components/permisos/editor-permisos";
import { FormularioSucursal } from "@/components/permisos/formulario-sucursal";

type PropsPermisos = PageProps<"/configuracion/permisos/[id]">;

export default function PaginaPermisosUsuario({ params, searchParams }: PropsPermisos) {
  return (
    <Suspense fallback={<Cargando />}>
      <ContenidoPermisosUsuario params={params} searchParams={searchParams} />
    </Suspense>
  );
}

function lista(valor: Json | null): string[] {
  if (!valor || typeof valor !== "object" || Array.isArray(valor)) return [];
  const claves = valor.permisos_denegados;
  return Array.isArray(claves) ? claves.filter((c): c is string => typeof c === "string") : [];
}

function sucursalDe(valor: Json | null): string | null | undefined {
  if (!valor || typeof valor !== "object" || Array.isArray(valor) || !("sucursal_id" in valor)) return undefined;
  return typeof valor.sucursal_id === "string" ? valor.sucursal_id : null;
}

/** «Apagó: …; encendió: …» o el cambio de sucursal, a partir de antes y después. */
function resumirCambio(antes: Json | null, despues: Json | null, nombres: Map<string, string>): string {
  const sucursal = sucursalDe(despues);
  if (sucursal !== undefined) {
    return `Sucursal: ${sucursal ? (nombres.get(sucursal) ?? "otra") : "todas (administración general)"}`;
  }
  const a = new Set(lista(antes));
  const d = new Set(lista(despues));
  const apagados = [...d].filter((c) => !a.has(c)).map(etiquetaPermiso);
  const encendidos = [...a].filter((c) => !d.has(c)).map(etiquetaPermiso);
  const partes = [
    apagados.length > 0 && `Apagó: ${apagados.join("; ")}`,
    encendidos.length > 0 && `Encendió: ${encendidos.join("; ")}`,
  ].filter(Boolean);
  return partes.join(" · ") || "Sin cambios";
}

async function ContenidoPermisosUsuario({ params, searchParams }: Pick<PropsPermisos, "params" | "searchParams">) {
  const usuario = await requerirUsuario();
  const volver = { href: RUTA_PERMISOS, etiqueta: "Permisos" };
  if (!usuario.esDesarrollador) {
    return (
      <>
        <Encabezado titulo="Permisos" volver={volver} />
        <SinPermiso mensaje="Solo la cuenta de desarrollador administra los permisos." />
      </>
    );
  }

  const { id } = await params;
  const { guardado, sucursal: sucursalGuardada } = await searchParams;
  if (!esUuid(id)) notFound();

  const supabase = await createClient();
  const [{ data: perfil }, { data: eventos }, { data: sucursales }] = await Promise.all([
    supabase
      .from("perfiles")
      .select("id, nombre, correo, rol, activo, es_desarrollador, permisos_denegados, sucursal_id, updated_at")
      .eq("id", id)
      .maybeSingle(),
    supabase
      .from("bitacora")
      .select("id, fecha, motivo, antes, despues, actor:perfiles!bitacora_actor_id_fkey(nombre)")
      .eq("entidad", "perfiles")
      .eq("registro_id", id)
      .in("accion", ["guardar_permisos_usuario", "asignar_sucursal_usuario"])
      .order("fecha", { ascending: false })
      .limit(20),
    supabase.from("sucursales").select("id, nombre").eq("activo", true).order("orden"),
  ]);
  if (!perfil) notFound();
  const nombresSucursal = new Map((sucursales ?? []).map((s) => [s.id, s.nombre]));

  const bloqueadasPorRol = MODULOS.flatMap((m) => m.funciones)
    .filter((f) => !rolPermiteFuncion(f.clave, perfil.rol))
    .map((f) => f.clave);

  return (
    <>
      <Encabezado
        titulo={`Permisos de ${perfil.nombre}`}
        descripcion={
          <span className="flex flex-wrap items-center gap-2">
            <span className="break-all">{presentarAcceso(perfil.correo) ?? "Sin usuario"}</span>
            <span>· Rol {ETIQUETAS_ROL[perfil.rol]}</span>
            <InsigniaEstado activo={perfil.activo} />
          </span>
        }
        volver={volver}
      />

      {guardado === "1" && <Notificacion mensaje="Permisos guardados. Se aplican en la próxima pantalla que abra el usuario." />}
      {sucursalGuardada === "1" && <Notificacion mensaje="Sucursal guardada. Se aplica en la próxima pantalla que abra el usuario." />}

      {perfil.es_desarrollador ? (
        <p className="aviso aviso-info">
          La cuenta de desarrollador siempre tiene todos los módulos y funciones de su rol, y ve todas las
          sucursales, para que nunca se quede sin acceso a esta pantalla.
        </p>
      ) : (
        <>
          <section aria-labelledby="titulo-sucursal" className="mb-6">
            <h2 id="titulo-sucursal" className="mb-3 text-lg font-semibold">
              Sucursal
            </h2>
            <FormularioSucursal
              key={perfil.sucursal_id ?? "todas"}
              accion={asignarSucursal.bind(null, perfil.id)}
              opciones={sucursales ?? []}
              actual={perfil.sucursal_id}
            />
          </section>
          {!perfil.activo && (
            <p className="aviso aviso-advertencia mb-4">
              Este usuario está inactivo y no puede entrar. Sus permisos se aplicarán cuando lo activen en Usuarios.
            </p>
          )}
          <EditorPermisos
            key={`${perfil.updated_at}-${perfil.permisos_denegados.join(",")}`}
            accion={guardarPermisos.bind(null, perfil.id)}
            denegadosIniciales={perfil.permisos_denegados}
            bloqueadasPorRol={bloqueadasPorRol}
          />
        </>
      )}

      <section aria-labelledby="titulo-bitacora-permisos" className="mt-8">
        <h2 id="titulo-bitacora-permisos" className="mb-3 text-lg font-semibold">
          Cambios de permisos y sucursal
        </h2>
        {(eventos ?? []).length === 0 ? (
          <p className="texto-tenue">Sin cambios registrados.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {(eventos ?? []).map((evento) => (
              <li key={evento.id} className="tarjeta p-3 text-sm">
                <p>
                  <span className="font-medium">{formatearFechaHora(evento.fecha)}</span> ·{" "}
                  {evento.actor?.nombre ?? "Procedimiento de base de datos"}
                </p>
                <p className="mt-1">{resumirCambio(evento.antes, evento.despues, nombresSucursal)}</p>
                {evento.motivo && <p className="texto-tenue">Motivo: {evento.motivo}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

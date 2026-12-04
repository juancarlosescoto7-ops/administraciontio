import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { puede } from "@/lib/auth/roles";
import { requerirUsuario } from "@/lib/auth/sesion";
import { esUuid } from "@/lib/catalogos/presentacion";
import { cerrarPrevencion } from "@/lib/flota/acciones";
import { ETIQUETAS_ORIGEN, rutaOrigen, type OrigenRecorrido } from "@/lib/flota/definiciones";
import { camposCerrarPrevencion } from "@/lib/flota/prevenciones";
import { formatearFechaHora } from "@/lib/formato";
import { createClient } from "@/lib/supabase/server";
import { Cargando, Encabezado } from "@/components/encabezado";
import { AvisoOperacion, FormularioOperacion } from "@/components/finanzas/operaciones";
import { Datos, Seccion } from "@/components/finanzas/resumen";
import { Tabla } from "@/components/finanzas/tabla";
import { InsigniaPrevencion } from "@/components/flota/insignias";
import type { ParametrosBusqueda } from "@/components/finanzas/filtros";

export default function PaginaPrevencion({ params, searchParams }: PageProps<"/prevenciones/[id]">) {
  return (
    <Suspense fallback={<Cargando />}>
      <Contenido params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Contenido({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: ParametrosBusqueda }) {
  const usuario = await requerirUsuario();
  const { id } = await params;
  const parametros = await searchParams;
  if (!esUuid(id)) notFound();

  const supabase = await createClient();
  const [{ data: p }, { data: revisiones, error }] = await Promise.all([
    supabase
      .from("prevenciones_vehiculo")
      .select(
        "id, vehiculo_id, descripcion, estado, created_at, cerrada_en, nota_cierre, vehiculos(nombre, estado), creador:perfiles!prevenciones_vehiculo_creado_por_fkey(nombre), cerrador:perfiles!prevenciones_vehiculo_cerrada_por_fkey(nombre)",
      )
      .eq("id", id)
      .maybeSingle(),
    supabase
      .from("revisiones_prevencion")
      .select("id, origen_tipo, origen_id, observacion, created_at, conductores(nombre), perfiles(nombre)")
      .eq("prevencion_id", id)
      .order("created_at", { ascending: false }),
  ]);
  if (!p) notFound();

  const pendiente = p.estado === "pendiente";
  const cierra = pendiente && puede("gestionarPrevenciones", usuario);

  return (
    <>
      <Encabezado
        titulo={`Falla · ${p.vehiculos?.nombre ?? "Vehículo"}`}
        descripcion={<InsigniaPrevencion estado={p.estado} />}
        volver={{ href: "/prevenciones", etiqueta: "Prevenciones" }}
        acciones={
          <Link href={`/flota/${p.vehiculo_id}`} className="boton boton-secundario">
            Kilometraje y mantenimiento
          </Link>
        }
      />
      <AvisoOperacion parametros={parametros} mensajes={{ registrada: "Falla registrada.", cerrada: "Falla cerrada." }} />
      {pendiente && (
        <p role="status" className="aviso aviso-advertencia mb-4">
          Pendiente: se muestra al reservar o asignar este vehículo, y antes de cada salida hay que confirmar que se revisó.
        </p>
      )}

      <Seccion titulo="Datos" fija>
        <Datos
          filas={[
            ["Falla observada", p.descripcion],
            ["Vehículo", p.vehiculos?.nombre ?? "—"],
            ["Registrada", `${formatearFechaHora(p.created_at)}${p.creador?.nombre ? ` · ${p.creador.nombre}` : ""}`],
            [
              pendiente ? "Estado" : p.estado === "resuelta" ? "Resuelta" : "Descartada",
              pendiente ? "Pendiente de revisar o reparar" : `${formatearFechaHora(p.cerrada_en)}${p.cerrador?.nombre ? ` · ${p.cerrador.nombre}` : ""}`,
            ],
            ...(p.nota_cierre ? [[p.estado === "resuelta" ? "Qué se hizo" : "Motivo", p.nota_cierre] as [string, string]] : []),
          ]}
        />
        {cierra && (
          <FormularioOperacion
            campos={camposCerrarPrevencion()}
            accion={cerrarPrevencion.bind(null, id)}
            textoEnviar="Cerrar falla"
            prefijo="cerrar-"
            tono="exito"
          />
        )}
      </Seccion>

      <Seccion titulo="Revisiones antes de salir" abierta>
        <p className="mb-3 text-sm texto-tenue">Cada vez que el vehículo salió con esta falla pendiente, alguien confirmó que se revisó.</p>
        {error ? (
          <p role="alert" className="aviso aviso-error">No se pudieron cargar las revisiones.</p>
        ) : (
          <Tabla
            filas={revisiones ?? []}
            enlace={(r) => rutaOrigen(r.origen_tipo, r.origen_id)}
            vacio="Todavía no salió con esta falla pendiente."
            columnas={[
              { clave: "fecha", etiqueta: "Fecha", celda: (r) => formatearFechaHora(r.created_at) },
              { clave: "servicio", etiqueta: "Servicio", celda: (r) => ETIQUETAS_ORIGEN[r.origen_tipo as OrigenRecorrido] ?? r.origen_tipo },
              { clave: "conductor", etiqueta: "Conductor", celda: (r) => r.conductores?.nombre ?? "—" },
              { clave: "observacion", etiqueta: "Observación", celda: (r) => r.observacion ?? "—" },
              { clave: "usuario", etiqueta: "Confirmó", celda: (r) => r.perfiles?.nombre ?? "—" },
            ]}
          />
        )}
      </Seccion>
    </>
  );
}

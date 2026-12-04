"use server";

import { usuarioActivoOpcional } from "@/lib/auth/sesion";
import { puede, type Permiso } from "@/lib/auth/roles";
import type { ActividadRecurso, OrigenOcupacion } from "@/lib/catalogos/definiciones";
import { esUuid } from "@/lib/catalogos/presentacion";
import { createClient } from "@/lib/supabase/server";

export type RecursoDisponible = {
  id: string;
  nombre: string;
  tipo: "vehiculo" | "conductor";
  disponible: boolean;
  detalle: string | null;
  /** Fallas reportadas pendientes del vehículo (Prevenciones). */
  fallas: string[];
};
export type ConsultaRecursos = { recursos: RecursoDisponible[] | null; error: string | null };

const MAXIMO_MS = 366 * 24 * 3_600_000;
const PERMISO: Record<ActividadRecurso, Permiso> = {
  alquileres: "gestionarAlquileres",
  transportes: "gestionarTransportes",
  ambulancias: "gestionarTraslados",
};
const ORIGENES: readonly OrigenOcupacion[] = ["alquiler", "transporte", "traslado"];

/**
 * Vehículos (y conductores, salvo en alquileres) con su disponibilidad en el
 * intervalo elegido en el formulario. Solo informa: al guardar, la base
 * vuelve a comprobar los cruces dentro de la transacción.
 */
export async function consultarRecursos(
  actividad: ActividadRecurso,
  inicioIso: string,
  finIso: string,
  origen: { tipo: OrigenOcupacion; id: string } | null = null,
): Promise<ConsultaRecursos> {
  const usuario = await usuarioActivoOpcional();
  if (!usuario) return { recursos: null, error: "Su sesión no está activa." };
  if (!(actividad in PERMISO) || !puede(PERMISO[actividad], usuario)) return { recursos: null, error: "Sin permiso." };
  const inicio = Date.parse(inicioIso);
  const fin = Date.parse(finIso);
  if (!Number.isFinite(inicio) || !Number.isFinite(fin) || fin <= inicio || fin - inicio > MAXIMO_MS) {
    return { recursos: null, error: "Indique fechas válidas para ver la disponibilidad." };
  }
  if (origen && (!ORIGENES.includes(origen.tipo) || !esUuid(origen.id))) return { recursos: null, error: "Operación no válida." };

  const supabase = await createClient();
  const desde = new Date(inicio).toISOString();
  const { data, error } =
    actividad === "ambulancias"
      ? await supabase.rpc("recursos_disponibles", {
          p_inicio: desde,
          p_minutos: Math.max(1, Math.round((fin - inicio) / 60_000)),
          ...(origen?.tipo === "traslado" ? { p_traslado_id: origen.id } : {}),
        })
      : await supabase.rpc("disponibilidad_recursos", {
          p_actividad: actividad,
          p_inicio: desde,
          p_fin: new Date(fin).toISOString(),
          ...(origen ? { p_origen_tipo: origen.tipo, p_origen_id: origen.id } : {}),
        });
  if (error) return { recursos: null, error: "No se pudo consultar la disponibilidad." };
  // Fallas pendientes de los vehículos: se ven antes de reservar o asignar.
  const vehiculos = (data ?? []).filter((r) => r.recurso_tipo !== "conductor").map((r) => r.recurso_id);
  const { data: prevenciones } = vehiculos.length
    ? await supabase
        .from("prevenciones_vehiculo")
        .select("vehiculo_id, descripcion")
        .in("vehiculo_id", vehiculos)
        .eq("estado", "pendiente")
        .order("created_at")
    : { data: [] };
  const fallas = new Map<string, string[]>();
  for (const p of prevenciones ?? []) fallas.set(p.vehiculo_id, [...(fallas.get(p.vehiculo_id) ?? []), p.descripcion]);
  return {
    recursos: (data ?? []).map((r) => ({
      id: r.recurso_id,
      nombre: r.nombre,
      tipo: r.recurso_tipo === "conductor" ? "conductor" : "vehiculo",
      disponible: r.disponible,
      detalle: r.disponible ? null : r.detalle,
      fallas: r.recurso_tipo === "conductor" ? [] : (fallas.get(r.recurso_id) ?? []),
    })),
    error: null,
  };
}

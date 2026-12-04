// Revisión de las fallas reportadas antes de que el vehículo salga (viaje,
// traslado o entrega de alquiler). Solo servidor; no es "use server".
import type { OrigenOcupacion } from "@/lib/catalogos/definiciones";
import type { Datos } from "@/lib/catalogos/validacion";
import { opcional } from "@/lib/finanzas/montos";
import { fallo, texto, traducir, type ClienteSupabase, type Fallo } from "@/lib/operaciones";
import { faltaConfirmarRevision, idsFallas, type FallaPendiente } from "./prevenciones";

/** Fallas pendientes del vehículo, de la más antigua a la más reciente. */
export async function fallasPendientes(supabase: ClienteSupabase, vehiculoId: string | null | undefined): Promise<FallaPendiente[]> {
  if (!vehiculoId) return [];
  const { data } = await supabase
    .from("prevenciones_vehiculo")
    .select("id, descripcion, created_at")
    .eq("vehiculo_id", vehiculoId)
    .eq("estado", "pendiente")
    .order("created_at");
  return data ?? [];
}

/**
 * Registra que se revisaron las fallas mostradas en pantalla. Si no había
 * ninguna no hace nada; si las había y no se confirmó, devuelve el error del
 * formulario. La base vuelve a exigirlo al iniciar o entregar.
 */
export async function revisarFallas(
  supabase: ClienteSupabase,
  origen: OrigenOcupacion,
  id: string,
  fallas: unknown,
  datos: Datos,
): Promise<Fallo | null> {
  const ids = idsFallas(fallas);
  if (ids === null) return fallo("Operación no válida.");
  const falta = faltaConfirmarRevision(ids.length, datos);
  if (falta) return fallo("Revise los campos marcados.", falta);
  if (ids.length === 0) return null;
  const { error } = await supabase.rpc("revisar_prevenciones", {
    p_origen_tipo: origen,
    p_origen_id: id,
    p_prevenciones: ids,
    p_observacion: opcional(texto(datos.observacion_revision)),
  });
  return error ? traducir(error) : null;
}

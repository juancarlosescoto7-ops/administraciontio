// Campos compartidos por las pantallas de servicio (alquiler, transporte y
// traslado): recursos elegidos con su disponibilidad en vivo y tarifa que
// propone el precio, todo en el mismo formulario.
import type { Campo, RecursoCampo, TarifaCampo } from "@/lib/catalogos/definiciones";
import { formatearMoneda } from "@/lib/formato";

/** Contexto de un formulario sin fechas propias (asignar recursos en el detalle). */
export type ContextoRecursos = Pick<RecursoCampo, "intervalo" | "origen">;

/** Vehículo o conductor opcional hasta iniciar, elegido en tarjetas con su disponibilidad. */
export function campoRecurso(nombre: string, etiqueta: string, recurso: RecursoCampo, seccion?: string): Campo {
  return { nombre, etiqueta, tipo: "seleccion", opcionesDinamicas: true, seccion, ayuda: "Opcional hasta iniciar.", recurso };
}

export function campoTarifa(tarifas: readonly TarifaCampo[]): Campo {
  return { nombre: "tarifa_id", etiqueta: "Tarifa", tipo: "seleccion", opcionesDinamicas: true, tarifas, ayuda: "Propone el precio; puede ajustarse." };
}

/** Tarifas por servicio (transporte y traslado): proponen su precio base. */
export function tarifasServicio(filas: readonly { id: string; nombre: string; precio_base: number }[]): TarifaCampo[] {
  return filas.map((t) => ({ valor: t.id, etiqueta: `${t.nombre} · ${formatearMoneda(t.precio_base)}`, precio: String(t.precio_base), porDia: false }));
}

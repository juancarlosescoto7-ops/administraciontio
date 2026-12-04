// Prevenciones: fallas vistas o escuchadas en un vehículo (2026-11-16). Las
// reglas (quién registra, revisión obligatoria antes de salir, cierre único)
// las aplica la base; aquí solo campos, textos y validaciones de forma.
import type { Campo, Opcion } from "@/lib/catalogos/definiciones";
import type { Datos } from "@/lib/catalogos/validacion";
import { esUuid } from "@/lib/catalogos/presentacion";

export type EstadoPrevencion = "pendiente" | "resuelta" | "descartada";

export const ETIQUETAS_ESTADO_PREVENCION: Record<EstadoPrevencion, string> = {
  pendiente: "Pendiente",
  resuelta: "Resuelta",
  descartada: "Descartada",
};

/** Filtro del listado: por omisión, las pendientes. */
export const FILTROS_PREVENCIONES: readonly Opcion[] = [
  { valor: "pendiente", etiqueta: "Pendientes" },
  { valor: "resuelta", etiqueta: "Resueltas" },
  { valor: "descartada", etiqueta: "Descartadas" },
  { valor: "todas", etiqueta: "Todas" },
];

const OPCIONES_CIERRE: readonly Opcion[] = [
  { valor: "resuelta", etiqueta: "Resuelta (se reparó o se corrigió)" },
  { valor: "descartada", etiqueta: "Descartada (no era una falla)" },
];

const CAMPO_DESCRIPCION: Campo = {
  nombre: "descripcion",
  etiqueta: "Falla observada",
  tipo: "texto_largo",
  requerido: true,
  max: 500,
  filas: 3,
  ayuda: "Qué se vio o se escuchó y dónde (p. ej., «ruido metálico en la rueda delantera derecha al frenar»).",
};

/** Registrar desde la ficha de flota del vehículo. */
export function camposPrevencion(): Campo[] {
  return [CAMPO_DESCRIPCION];
}

/** Registrar desde el listado: hay que elegir el vehículo. */
export function camposPrevencionConVehiculo(vehiculos: readonly Opcion[]): Campo[] {
  return [
    { nombre: "vehiculo_id", etiqueta: "Vehículo", tipo: "seleccion", requerido: true, opciones: vehiculos, opcionesDinamicas: true },
    CAMPO_DESCRIPCION,
  ];
}

export function camposCerrarPrevencion(): Campo[] {
  return [
    { nombre: "estado", etiqueta: "Resultado", tipo: "seleccion", requerido: true, opciones: OPCIONES_CIERRE },
    {
      nombre: "nota",
      etiqueta: "Qué se hizo o por qué se descarta",
      tipo: "texto_largo",
      requerido: true,
      max: 500,
      filas: 3,
    },
  ];
}

export type FallaPendiente = { id: string; descripcion: string; created_at: string };

export const CAMPO_REVISADAS = "prevenciones_revisadas";

/**
 * Confirmación al iniciar un viaje o traslado (lo revisa el conductor) o al
 * entregar un alquiler. Sin fallas pendientes no se pide nada.
 */
export function camposRevisionFallas(pendientes: number, conConductor: boolean): Campo[] {
  if (pendientes <= 0) return [];
  return [
    {
      nombre: CAMPO_REVISADAS,
      etiqueta: conConductor
        ? `El conductor revisó ${pendientes === 1 ? "la falla reportada" : `las ${pendientes} fallas reportadas`} antes de salir`
        : `Se ${pendientes === 1 ? "revisó la falla reportada" : `revisaron las ${pendientes} fallas reportadas`} antes de entregar`,
      tipo: "booleano",
      seccion: "Fallas reportadas del vehículo",
      ayuda: "Queda registrado quién lo confirmó y en qué servicio. Si la falla ya se reparó, ciérrela en Prevenciones.",
    },
    {
      nombre: "observacion_revision",
      etiqueta: "Observación de la revisión",
      tipo: "texto",
      max: 300,
      ayuda: "Opcional: qué se encontró al revisar.",
    },
  ];
}

/** Identificadores de fallas mostradas en pantalla: solo UUID, sin repetir (máximo 50). */
export function idsFallas(valores: unknown): string[] | null {
  if (!Array.isArray(valores) || valores.length > 50 || !valores.every((v) => esUuid(v))) return null;
  return [...new Set(valores as string[])];
}

/** Error del formulario si hay fallas pendientes y no se confirmó su revisión. */
export function faltaConfirmarRevision(pendientes: number, datos: Datos): Record<string, string> | null {
  if (pendientes === 0 || datos[CAMPO_REVISADAS] === true) return null;
  return { [CAMPO_REVISADAS]: "Confirme que se revisaron las fallas reportadas antes de salir." };
}

/** «1 falla reportada» / «3 fallas reportadas». */
export function textoFallas(cantidad: number): string {
  return cantidad === 1 ? "1 falla reportada" : `${cantidad} fallas reportadas`;
}

import type { Campo, Opcion, TarifaCampo } from "@/lib/catalogos/definiciones";
import { puede, type Sujeto } from "@/lib/auth/roles";
import { camposKmSalida } from "@/lib/flota/definiciones";
import { formatearMoneda } from "@/lib/formato";
import type { Database } from "@/lib/supabase/tipos-bd";

type Enums = Database["public"]["Enums"];
export type EstadoAlquiler = Enums["estado_alquiler"];
export type NivelCombustible = Enums["nivel_combustible"];

export const ETIQUETAS_ESTADO_ALQUILER: Record<EstadoAlquiler, string> = {
  reservado: "Reservado",
  entregado: "Entregado",
  devuelto: "Devuelto",
  cancelado: "Cancelado",
};

export const ETIQUETAS_COMBUSTIBLE: Record<NivelCombustible, string> = {
  vacio: "Vacío",
  cuarto: "1/4",
  medio: "1/2",
  tres_cuartos: "3/4",
  lleno: "Lleno",
};

const NIVELES: readonly NivelCombustible[] = ["vacio", "cuarto", "medio", "tres_cuartos", "lleno"];
const OPCIONES_COMBUSTIBLE: readonly Opcion[] = NIVELES.map((valor) => ({ valor, etiqueta: ETIQUETAS_COMBUSTIBLE[valor] }));

export const ESTADOS_LISTADO_ALQUILER: readonly Opcion[] = [
  { valor: "activos", etiqueta: "Reservados y entregados" },
  { valor: "reservado", etiqueta: "Reservados" },
  { valor: "entregado", etiqueta: "Entregados" },
  { valor: "devuelto", etiqueta: "Devueltos" },
  { valor: "cancelado", etiqueta: "Cancelados" },
  { valor: "todos", etiqueta: "Todos" },
];

// --- Precio sugerido -----------------------------------------------------

/** Días cobrables: bloques de 24 horas iniciados, mínimo uno. */
export function diasAlquiler(entrega: string, devolucion: string): number {
  const horas = (new Date(devolucion).getTime() - new Date(entrega).getTime()) / 3_600_000;
  if (!Number.isFinite(horas) || horas <= 0) return 1;
  return Math.max(1, Math.ceil(horas / 24));
}

/** Tarifa diaria × días, en texto decimal (centavos enteros, sin float). */
export function precioSugerido(precioDia: number | string, dias: number): string {
  const centavos = Math.round(Number(precioDia) * 100) * dias;
  return `${Math.trunc(centavos / 100)}.${String(centavos % 100).padStart(2, "0")}`;
}

/** Diferencia de combustible en cuartos de tanque (negativa si volvió con menos). */
export function diferenciaCombustible(salida: NivelCombustible | null, regreso: NivelCombustible | null): number | null {
  if (!salida || !regreso) return null;
  return NIVELES.indexOf(regreso) - NIVELES.indexOf(salida);
}

// --- Acciones según estado y rol (espejo de la base) -----------------------

export type AccionesAlquiler = { modificar: boolean; entregar: boolean; devolver: boolean; cancelar: boolean };

export function accionesAlquiler(estado: EstadoAlquiler, rol: Sujeto): AccionesAlquiler {
  const gestiona = puede("gestionarAlquileres", rol);
  return {
    modificar: gestiona && estado === "reservado",
    entregar: gestiona && estado === "reservado",
    devolver: gestiona && estado === "entregado",
    cancelar: gestiona && estado === "reservado",
  };
}

// --- Campos -------------------------------------------------------------

const CAMPO_ENTREGA: Campo = { nombre: "entrega", etiqueta: "Entrega prevista", tipo: "fecha_hora", requerido: true };
const CAMPO_DEVOLUCION: Campo = {
  nombre: "devolucion",
  etiqueta: "Devolución prevista",
  tipo: "fecha_hora",
  requerido: true,
  duracionDesde: "entrega",
  ayuda: "Indíquela o calcúlela con una duración. Un día equivale a 24 horas.",
};
const campoVehiculo = (alquilerId?: string): Campo => ({
  nombre: "vehiculo_id",
  etiqueta: "Vehículo",
  tipo: "seleccion",
  requerido: true,
  opcionesDinamicas: true,
  recurso: { actividad: "alquileres", tipo: "vehiculo", ...(alquilerId ? { origen: { tipo: "alquiler", id: alquilerId } } : {}) },
});

/**
 * Reserva en una sola pantalla: fechas, vehículo libre (en vivo), tarifa que
 * propone el precio y precio pactado. La base vuelve a comprobar todo al guardar.
 */
export function camposReserva({ ahora, tarifas = [] }: { ahora?: string; tarifas?: readonly TarifaCampo[] } = {}): Campo[] {
  return [
    { ...CAMPO_ENTREGA, predeterminado: ahora },
    CAMPO_DEVOLUCION,
    campoVehiculo(),
    { nombre: "tarifa_id", etiqueta: "Tarifa", tipo: "seleccion", opcionesDinamicas: true, tarifas, ayuda: "Propone el precio; puede ajustarse." },
    { nombre: "precio", etiqueta: "Precio total pactado", tipo: "monto", requerido: true },
    { nombre: "notas", etiqueta: "Observaciones", tipo: "texto_largo", max: 1000 },
  ];
}

/** Tarifas de alquiler para el selector: las «por día» se multiplican por los días. */
export function tarifasAlquiler(filas: readonly { id: string; nombre: string; precio_base: number; unidad: string }[]): TarifaCampo[] {
  return filas.map((t) => ({
    valor: t.id,
    etiqueta: `${t.nombre} · ${formatearMoneda(t.precio_base)}${t.unidad === "dia" ? " por día" : " por servicio"}`,
    precio: String(t.precio_base),
    porDia: t.unidad === "dia",
  }));
}

export function camposModificar(alquilerId?: string): Campo[] {
  return [
    CAMPO_ENTREGA,
    CAMPO_DEVOLUCION,
    campoVehiculo(alquilerId),
    { nombre: "precio", etiqueta: "Precio total pactado", tipo: "monto", requerido: true },
    { nombre: "notas", etiqueta: "Observaciones", tipo: "texto_largo", max: 1000 },
    { nombre: "motivo", etiqueta: "Motivo del cambio", tipo: "texto_largo", requerido: true, max: 300 },
  ];
}

/** esperado: última llegada registrada del vehículo (la salida debe coincidir). */
export function camposEntrega(esperado: number | null = null): Campo[] {
  const [km, motivo] = camposKmSalida(esperado);
  return [
    { ...km, nombre: "km", predeterminado: esperado === null ? undefined : String(esperado) },
    { nombre: "combustible", etiqueta: "Combustible de salida", tipo: "seleccion", requerido: true, opciones: OPCIONES_COMBUSTIBLE },
    { nombre: "notas", etiqueta: "Observaciones de entrega", tipo: "texto_largo", max: 1000 },
    motivo,
  ];
}

/** Dos líneas de cargos adicionales expresos (concepto + importe). */
export const LINEAS_ADICIONALES = [1, 2] as const;

export function camposDevolucion(aplicaAnticipo: boolean, corrigeKm: boolean): Campo[] {
  return [
    { nombre: "km", etiqueta: "Kilometraje de regreso", tipo: "entero", requerido: true, min: 0, max: 9_999_999 },
    { nombre: "combustible", etiqueta: "Combustible de regreso", tipo: "seleccion", requerido: true, opciones: OPCIONES_COMBUSTIBLE },
    { nombre: "notas", etiqueta: "Observaciones de devolución", tipo: "texto_largo", max: 1000 },
    ...LINEAS_ADICIONALES.flatMap((n): Campo[] => [
      {
        nombre: `adicional${n}_concepto`,
        etiqueta: `Cargo adicional ${n}: concepto`,
        tipo: "texto",
        max: 200,
        seccion: n === 1 ? "Cargos adicionales (solo si corresponden, con concepto e importe)" : undefined,
      },
      { nombre: `adicional${n}_monto`, etiqueta: `Cargo adicional ${n}: importe`, tipo: "monto" },
    ]),
    ...(aplicaAnticipo
      ? ([
          {
            nombre: "aplicar_anticipo",
            etiqueta: "Aplicar saldo a favor del cliente",
            tipo: "monto",
            seccion: "Cobro",
            ayuda: "Se aplica al cargo del alquiler sin nueva entrada de dinero.",
          },
        ] satisfies Campo[])
      : []),
    ...(corrigeKm
      ? ([
          {
            nombre: "motivo_km",
            etiqueta: "Motivo de corrección de kilometraje (solo administrador)",
            tipo: "texto",
            max: 300,
            ayuda: "Solo si el kilometraje de regreso es menor que el de salida.",
          },
        ] satisfies Campo[])
      : []),
  ];
}

/** Valida que cada cargo adicional tenga concepto e importe a la vez. */
export function leerAdicionales(datos: Record<string, unknown>): { adicionales: { concepto: string; monto: string }[]; errores: Record<string, string> } {
  const adicionales: { concepto: string; monto: string }[] = [];
  const errores: Record<string, string> = {};
  for (const n of LINEAS_ADICIONALES) {
    const concepto = datos[`adicional${n}_concepto`];
    const monto = datos[`adicional${n}_monto`];
    if (typeof concepto === "string" && typeof monto === "string") adicionales.push({ concepto, monto });
    else if (typeof concepto === "string") errores[`adicional${n}_monto`] = "Indique el importe del cargo adicional.";
    else if (typeof monto === "string") errores[`adicional${n}_concepto`] = "Indique el concepto del cargo adicional.";
  }
  return { adicionales, errores };
}

export function camposCancelarAlquiler(): Campo[] {
  return [
    { nombre: "motivo", etiqueta: "Motivo", tipo: "texto_largo", requerido: true, max: 300 },
    { nombre: "confirmar", etiqueta: "Confirmo la cancelación de la reserva", tipo: "booleano", ayuda: "Queda registrado con su usuario." },
  ];
}

// Descuentos a clientes (2026-11-12). Campos y validación de formulario; los
// importes se comparan en centavos enteros y el cálculo definitivo (porcentaje
// a lempiras, tope en lo pendiente) lo hace PostgreSQL.
import type { Campo, Opcion } from "@/lib/catalogos/definiciones";
import { aCentavos, centavosATexto } from "@/lib/finanzas/montos";
import { formatearMoneda } from "@/lib/formato";

export type TipoDescuento = "monto" | "porcentaje";
export type ServicioDescuento = "membresia" | "alquiler" | "transporte" | "traslado";
export type Descuento = { tipo: TipoDescuento; valor: string; motivo: string };

export const SERVICIOS_DESCUENTO: readonly ServicioDescuento[] = ["membresia", "alquiler", "transporte", "traslado"];

export function esServicioDescuento(valor: unknown): valor is ServicioDescuento {
  return typeof valor === "string" && (SERVICIOS_DESCUENTO as readonly string[]).includes(valor);
}

export const OPCIONES_TIPO_DESCUENTO: readonly Opcion[] = [
  { valor: "monto", etiqueta: "Lempiras (L)" },
  { valor: "porcentaje", etiqueta: "Porcentaje (%)" },
];

export const ETIQUETAS_ORIGEN_DESCUENTO: Record<string, string> = {
  pactado: "Pactado al registrar",
  posterior: "Sobre el cargo",
};

/** Rutas de detalle a las que vuelve una operación de descuento. */
export const RETORNO_DESCUENTO = /^\/(finanzas\/cargos|ambulancias|alquileres|transportes|membresias)\/[0-9a-f-]{36}$/i;

/**
 * Campos del descuento. En los formularios de alta van al final, opcionales
 * y en su propia sección; en las fichas, como formulario propio.
 */
export function camposDescuento({
  seccion,
  requerido = false,
  ayudaValor,
}: { seccion?: string; requerido?: boolean; ayudaValor?: string } = {}): Campo[] {
  return [
    { nombre: "descuento_tipo", etiqueta: "Tipo de descuento", tipo: "seleccion", requerido, opciones: OPCIONES_TIPO_DESCUENTO, seccion },
    {
      nombre: "descuento_valor",
      etiqueta: "Descuento",
      tipo: "monto",
      requerido,
      ayuda: ayudaValor ?? "En lempiras o en porcentaje, según el tipo elegido.",
    },
    {
      nombre: "descuento_motivo",
      etiqueta: "Motivo del descuento",
      tipo: "texto",
      requerido,
      max: 300,
      ayuda: "Queda registrado con su usuario.",
    },
  ];
}

type Lectura = { descuento: Descuento | null; errores?: undefined } | { descuento?: undefined; errores: Record<string, string> };

/**
 * Lee el descuento de los datos ya validados del formulario. Todo vacío = sin
 * descuento. `precio`: tope de un descuento en lempiras (precio pactado).
 */
export function leerDescuento(
  datos: Record<string, unknown>,
  precio: string | number | null = null,
): Lectura {
  const tipo = typeof datos.descuento_tipo === "string" ? datos.descuento_tipo : null;
  const valor = typeof datos.descuento_valor === "string" ? datos.descuento_valor : null;
  const motivo = typeof datos.descuento_motivo === "string" ? datos.descuento_motivo.trim() : "";
  if (tipo === null && valor === null && motivo === "") return { descuento: null };

  const errores: Record<string, string> = {};
  if (tipo !== "monto" && tipo !== "porcentaje") errores.descuento_tipo = "Elija lempiras o porcentaje.";
  const centavos = aCentavos(valor);
  if (centavos === null || centavos <= 0) errores.descuento_valor = "Indique un descuento mayor que cero.";
  else if (tipo === "porcentaje" && centavos > 100_00) errores.descuento_valor = "El porcentaje no puede ser mayor que 100.";
  else if (tipo === "monto" && precio !== null) {
    const tope = aCentavos(precio);
    if (tope !== null && centavos > tope) errores.descuento_valor = "El descuento no puede superar el precio pactado.";
  }
  if (motivo === "") errores.descuento_motivo = "Indique el motivo del descuento.";
  if (Object.keys(errores).length > 0) return { errores };
  return { descuento: { tipo: tipo as TipoDescuento, valor: centavosATexto(centavos!), motivo } };
}

/** Importe del descuento sobre una base, como lo calcula la base (2 decimales, redondeo). */
export function importeDescuento(tipo: TipoDescuento, valor: string | number, base: string | number | null): number | null {
  const v = aCentavos(valor);
  if (v === null) return null;
  if (tipo === "monto") return v;
  const b = aCentavos(base);
  if (b === null) return null;
  // b (centavos) × v (centésimas de punto) / 10 000, redondeo a medio centavo hacia arriba como numeric.
  return Math.round((b * v) / 10_000);
}

/** «10 %» o «L 250.00». */
export function textoDescuento(tipo: string | null | undefined, valor: string | number | null | undefined): string {
  if (!tipo || valor === null || valor === undefined) return "Sin descuento";
  return tipo === "porcentaje"
    ? `${Number(valor).toLocaleString("es-HN", { maximumFractionDigits: 2 })} %`
    : formatearMoneda(valor);
}

/**
 * Precio menos el descuento pactado (para estimaciones en pantalla; el cargo
 * lo calcula la base). Sin precio: null. Nunca negativo.
 */
export function precioNeto(
  precio: string | number | null | undefined,
  tipo: string | null | undefined,
  valor: string | number | null | undefined,
): string | null {
  const bruto = aCentavos(precio ?? null);
  if (bruto === null) return null;
  if ((tipo !== "monto" && tipo !== "porcentaje") || valor === null || valor === undefined) return centavosATexto(bruto);
  const descuento = importeDescuento(tipo, valor, precio ?? null) ?? 0;
  return centavosATexto(Math.max(bruto - descuento, 0));
}

/** Campos opcionales del descuento al final de un formulario de alta. */
export function camposDescuentoAlta(membresia = false): Campo[] {
  return camposDescuento({
    seccion: membresia ? "Descuento por cuota (opcional)" : "Descuento (opcional)",
    ayudaValor: membresia
      ? "Se aplica a cada cuota: en lempiras o en porcentaje del precio de la cuota."
      : "Se aplica cuando se genere el cargo del servicio: en lempiras o en porcentaje del precio pactado.",
  });
}

// Enlaces a «Registrar cobro» desde otras pantallas: el cobro vuelve a la
// pantalla de origen y puede llegar con el importe propuesto.

/** Pantallas de detalle a las que puede volver un cobro (nunca una URL libre). */
const RETORNO_COBRO = /^\/(finanzas\/cargos|finanzas\/pendientes|ambulancias|alquileres|transportes|membresias|clientes)\/[0-9a-f-]{36}$/i;

export function esRetornoCobro(ruta: unknown): ruta is string {
  return typeof ruta === "string" && RETORNO_COBRO.test(ruta);
}

/** Importe propuesto válido (positivo, con dos decimales como máximo) o null. */
export function montoPropuesto(valor: unknown): string | null {
  if (typeof valor !== "string" || !/^\d{1,12}(\.\d{1,2})?$/.test(valor)) return null;
  return Number(valor) > 0 ? Number(valor).toFixed(2) : null;
}

export function rutaNuevoCobro(
  clienteId: string,
  opciones: { volver?: string | null; monto?: number | string | null } = {},
): string {
  const parametros = new URLSearchParams({ cliente: clienteId });
  const monto = opciones.monto === null || opciones.monto === undefined ? null : montoPropuesto(Number(opciones.monto).toFixed(2));
  if (monto) parametros.set("monto", monto);
  if (esRetornoCobro(opciones.volver)) parametros.set("volver", opciones.volver);
  return `/finanzas/cobros/nuevo?${parametros.toString()}`;
}

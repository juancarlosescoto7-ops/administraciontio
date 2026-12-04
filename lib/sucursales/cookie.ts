/** Cookie con la sucursal elegida en la barra por quien ve todas. */
export const COOKIE_SUCURSAL = "erp-sucursal";

const PATRON_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** El valor de la cookie si es un identificador válido; si no, null (= todas). */
export function sucursalValida(valor: unknown): string | null {
  return typeof valor === "string" && PATRON_UUID.test(valor) ? valor : null;
}

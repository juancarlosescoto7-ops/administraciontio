// Descuento pactado al dar de alta un servicio. No es "use server": nada de lo
// exportado queda expuesto como acción invocable desde el navegador.
import { puede } from "@/lib/auth/roles";
import { usuarioActivoOpcional } from "@/lib/auth/sesion";
import { decimal } from "@/lib/finanzas/montos";
import { fallo, traducir, type ClienteSupabase, type Fallo } from "@/lib/operaciones";
import { leerDescuento, type Descuento, type ServicioDescuento } from "./definiciones";

/**
 * Valida el descuento del formulario de alta ANTES de guardar el servicio.
 * Sin descuento, o con descuento y permiso: { descuento }. Si no: el fallo.
 */
export async function descuentoDelAlta(
  datos: Record<string, unknown>,
  precio: string | number | null,
): Promise<{ descuento: Descuento | null } | Fallo> {
  const lectura = leerDescuento(datos, precio);
  if (lectura.errores) return fallo("Revise los campos marcados.", lectura.errores);
  if (lectura.descuento) {
    const usuario = await usuarioActivoOpcional();
    if (!usuario || !puede("otorgarDescuentos", usuario)) {
      return fallo("Su usuario no puede otorgar descuentos.", { descuento_tipo: "Deje el descuento vacío." });
    }
  }
  return { descuento: lectura.descuento };
}

/**
 * Guarda el descuento pactado del servicio recién creado. Si falla, el
 * servicio ya quedó guardado (su clave evita duplicarlo): se explica y se
 * puede reenviar el mismo formulario o fijarlo desde la ficha.
 */
export async function pactarTrasAlta(
  supabase: ClienteSupabase,
  servicio: ServicioDescuento,
  id: string,
  descuento: Descuento | null,
  nombre: string,
): Promise<Fallo | null> {
  if (!descuento) return null;
  const { error } = await supabase.rpc("pactar_descuento", {
    p_servicio: servicio,
    p_servicio_id: id,
    p_tipo: descuento.tipo,
    p_valor: decimal(descuento.valor),
    p_motivo: descuento.motivo,
    // En la membresía, las cuotas emitidas al darla de alta también.
    p_incluir_emitidas: servicio === "membresia",
  });
  if (!error) return null;
  const motivo = traducir(error);
  return {
    error: `Se guardó ${nombre}, pero no su descuento: ${motivo.error} Corríjalo y pulse de nuevo el botón (no se duplicará ${nombre}) o fíjelo desde su ficha.`,
    errores: {},
  };
}

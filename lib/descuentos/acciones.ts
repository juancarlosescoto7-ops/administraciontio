"use server";

import type { EstadoFormulario } from "@/lib/catalogos/estado";
import { esUuid } from "@/lib/catalogos/presentacion";
import { camposCorreccion } from "@/lib/finanzas/definiciones";
import { decimal } from "@/lib/finanzas/montos";
import { clave, fallo, procesar, SIN_CLAVE, traducir } from "@/lib/operaciones";
import { camposDescuento, esServicioDescuento, leerDescuento, RETORNO_DESCUENTO } from "./definiciones";

const INVALIDA = fallo("Operación no válida.");

/** Descuento sobre lo pendiente de un cargo vigente (public.otorgar_descuento). */
export async function otorgarDescuento(
  cargoId: string,
  volver: string,
  anterior: EstadoFormulario,
  formData: FormData,
): Promise<EstadoFormulario> {
  return procesar(anterior, formData, camposDescuento({ requerido: true }), "otorgarDescuentos", async (datos, supabase) => {
    const idempotencia = clave(formData);
    if (!idempotencia) return SIN_CLAVE;
    // Los argumentos enlazados llegan del cliente: se validan como cualquier dato.
    if (!esUuid(cargoId) || !RETORNO_DESCUENTO.test(volver)) return INVALIDA;
    const lectura = leerDescuento(datos);
    if (lectura.errores) return fallo("Revise los campos marcados.", lectura.errores);
    if (!lectura.descuento) return fallo("Indique el descuento.");
    const { error } = await supabase.rpc("otorgar_descuento", {
      p_idempotencia: idempotencia,
      p_cargo_id: cargoId,
      p_tipo: lectura.descuento.tipo,
      p_valor: decimal(lectura.descuento.valor),
      p_motivo: lectura.descuento.motivo,
    });
    if (error) return traducir(error);
    return { destino: `${volver}?descuento=1` };
  });
}

/**
 * Fija o cambia el descuento pactado de un servicio (public.pactar_descuento).
 * En la membresía, `incluir_emitidas` lo aplica también a las cuotas ya
 * emitidas que siguen sin pagos ni descuentos.
 */
export async function pactarDescuento(
  servicio: string,
  id: string,
  volver: string,
  anterior: EstadoFormulario,
  formData: FormData,
): Promise<EstadoFormulario> {
  const campos = [
    ...camposDescuento({ requerido: true }),
    ...(servicio === "membresia"
      ? [{ nombre: "incluir_emitidas", etiqueta: "Aplicar también a las cuotas ya emitidas sin pagos", tipo: "booleano" as const }]
      : []),
  ];
  return procesar(anterior, formData, campos, "otorgarDescuentos", async (datos, supabase) => {
    if (!esServicioDescuento(servicio) || !esUuid(id) || !RETORNO_DESCUENTO.test(volver)) return INVALIDA;
    const lectura = leerDescuento(datos);
    if (lectura.errores) return fallo("Revise los campos marcados.", lectura.errores);
    if (!lectura.descuento) return fallo("Indique el descuento.");
    const { error } = await supabase.rpc("pactar_descuento", {
      p_servicio: servicio,
      p_servicio_id: id,
      p_tipo: lectura.descuento.tipo,
      p_valor: decimal(lectura.descuento.valor),
      p_motivo: lectura.descuento.motivo,
      p_incluir_emitidas: datos.incluir_emitidas === true,
    });
    if (error) return traducir(error);
    return { destino: `${volver}?descuento=1` };
  });
}

/** Quita el descuento pactado (no afecta los cargos ya emitidos). */
export async function quitarDescuentoPactado(
  servicio: string,
  id: string,
  volver: string,
  anterior: EstadoFormulario,
  formData: FormData,
): Promise<EstadoFormulario> {
  const campos = [{ nombre: "motivo", etiqueta: "Motivo", tipo: "texto" as const, max: 300 }];
  return procesar(anterior, formData, campos, "otorgarDescuentos", async (datos, supabase) => {
    if (!esServicioDescuento(servicio) || !esUuid(id) || !RETORNO_DESCUENTO.test(volver)) return INVALIDA;
    const { error } = await supabase.rpc("pactar_descuento", {
      p_servicio: servicio,
      p_servicio_id: id,
      p_tipo: null as unknown as string,
      p_valor: null as unknown as number,
      p_motivo: (typeof datos.motivo === "string" ? datos.motivo : null) as unknown as string,
    });
    if (error) return traducir(error);
    return { destino: `${volver}?descuento=1` };
  });
}

/** Reverso con motivo y confirmación: lo descontado vuelve a quedar pendiente. */
export async function reversarDescuento(
  descuentoId: string,
  volver: string,
  anterior: EstadoFormulario,
  formData: FormData,
): Promise<EstadoFormulario> {
  return procesar(anterior, formData, camposCorreccion(""), "otorgarDescuentos", async (datos, supabase) => {
    if (!esUuid(descuentoId) || !RETORNO_DESCUENTO.test(volver)) return INVALIDA;
    if (datos.confirmar !== true) {
      return fallo("Revise los campos marcados.", { confirmar: "Marque la casilla para confirmar." });
    }
    const { error } = await supabase.rpc("reversar_descuento", {
      p_descuento_id: descuentoId,
      p_motivo: String(datos.motivo),
    });
    if (error) return traducir(error);
    return { destino: `${volver}?descuento_reversado=1` };
  });
}

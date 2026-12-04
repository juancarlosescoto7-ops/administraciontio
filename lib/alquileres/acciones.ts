"use server";

import { usuarioActivoOpcional } from "@/lib/auth/sesion";
import { puede } from "@/lib/auth/roles";
import type { EstadoFormulario } from "@/lib/catalogos/estado";
import { esUuid } from "@/lib/catalogos/presentacion";
import { decimal, opcional } from "@/lib/finanzas/montos";
import { clave, fallo, procesar, SIN_CLAVE, texto, traducir } from "@/lib/operaciones";
import { camposRevisionFallas, idsFallas } from "@/lib/flota/prevenciones";
import { revisarFallas } from "@/lib/flota/revision";
import { leerLineas, NOMBRE_CAMPO_LINEAS } from "@/lib/bonos/lineas";
import { falloTrasServicio, registrarLineas } from "@/lib/bonos/servidor";
import { camposDescuentoAlta } from "@/lib/descuentos/definiciones";
import { descuentoDelAlta, pactarTrasAlta } from "@/lib/descuentos/servidor";
import {
  camposCancelarAlquiler,
  camposDevolucion,
  camposEntrega,
  camposModificar,
  camposReserva,
  leerAdicionales,
  type NivelCombustible,
} from "./definiciones";

const INVALIDA = fallo("Operación no válida.");
const ruta = (id: string) => `/alquileres/${id}`;
const esMomento = (valor: string) => !Number.isNaN(Date.parse(valor));

/** Reserva en una sola pantalla: fechas, vehículo, tarifa y precio llegan en el mismo formulario. */
export async function registrarAlquiler(clienteId: string, anterior: EstadoFormulario, formData: FormData): Promise<EstadoFormulario> {
  const campos = [...camposReserva(), ...camposDescuentoAlta()];
  return procesar(anterior, formData, campos, "gestionarAlquileres", async (datos, supabase) => {
    const idempotencia = clave(formData);
    if (!idempotencia) return SIN_CLAVE;
    if (!esUuid(clienteId)) return INVALIDA;
    const entrega = String(datos.entrega);
    const devolucion = String(datos.devolucion);
    const tarifaId = texto(datos.tarifa_id);
    if (!esMomento(entrega) || !esMomento(devolucion)) return INVALIDA;
    if (Date.parse(devolucion) <= Date.parse(entrega)) {
      return fallo("Revise los campos marcados.", { devolucion: "La devolución debe ser posterior a la entrega." });
    }
    // El descuento se valida antes de guardar nada (y exige el permiso).
    const alta = await descuentoDelAlta(datos, texto(datos.precio));
    if ("error" in alta) return alta;
    // Bonos y gastos de la reserva: se validan antes de guardar nada.
    const lectura = leerLineas(formData.get(NOMBRE_CAMPO_LINEAS));
    if (lectura.error !== undefined) return fallo(lectura.error);
    const { data, error } = await supabase.rpc("registrar_alquiler", {
      p_idempotencia: idempotencia,
      p_cliente_id: clienteId,
      p_vehiculo_id: String(datos.vehiculo_id),
      p_entrega_prevista: entrega,
      p_devolucion_prevista: devolucion,
      p_tarifa_id: opcional(tarifaId),
      p_precio: decimal(String(datos.precio)),
      p_notas: opcional(texto(datos.notas)),
    });
    if (error) return traducir(error);
    const errorDescuento = await pactarTrasAlta(supabase, "alquiler", data, alta.descuento, "la reserva");
    if (errorDescuento) return errorDescuento;
    const errorLineas = await registrarLineas(supabase, "alquiler", data, lectura.lineas);
    if (errorLineas) return falloTrasServicio("la reserva", errorLineas);
    return { destino: `${ruta(data)}?guardado=1` };
  });
}

export async function modificarAlquiler(
  id: string,
  tarifaId: string | null,
  anterior: EstadoFormulario,
  formData: FormData,
): Promise<EstadoFormulario> {
  return procesar(anterior, formData, camposModificar(), "gestionarAlquileres", async (datos, supabase) => {
    if (!esUuid(id) || (tarifaId !== null && !esUuid(tarifaId))) return INVALIDA;
    const { error } = await supabase.rpc("modificar_alquiler", {
      p_alquiler_id: id,
      p_vehiculo_id: String(datos.vehiculo_id),
      p_entrega_prevista: String(datos.entrega),
      p_devolucion_prevista: String(datos.devolucion),
      p_tarifa_id: opcional(tarifaId),
      p_precio: decimal(String(datos.precio)),
      p_notas: opcional(texto(datos.notas)),
      p_motivo: String(datos.motivo),
    });
    if (error) return traducir(error);
    return { destino: `${ruta(id)}?modificado=1` };
  });
}

/** fallas: las pendientes del vehículo que se mostraron al entregar (hay que confirmar su revisión). */
export async function entregarAlquiler(
  id: string,
  fallas: string[],
  anterior: EstadoFormulario,
  formData: FormData,
): Promise<EstadoFormulario> {
  const campos = [...camposEntrega(), ...camposRevisionFallas(idsFallas(fallas)?.length ?? 0, false)];
  return procesar(anterior, formData, campos, "gestionarAlquileres", async (datos, supabase) => {
    if (!esUuid(id)) return INVALIDA;
    const errorFallas = await revisarFallas(supabase, "alquiler", id, fallas, datos);
    if (errorFallas) return errorFallas;
    const { error } = await supabase.rpc("entregar_alquiler", {
      p_alquiler_id: id,
      p_km_salida: Number(datos.km),
      p_combustible: datos.combustible as NivelCombustible,
      p_notas: opcional(texto(datos.notas)),
      p_motivo_descuadre_km: opcional(texto(datos.motivo_descuadre_km)),
    });
    if (error) return traducir(error);
    return { destino: `${ruta(id)}?entregado=1` };
  });
}

export async function devolverAlquiler(
  id: string,
  aplicaAnticipo: boolean,
  anterior: EstadoFormulario,
  formData: FormData,
): Promise<EstadoFormulario> {
  const usuario = await usuarioActivoOpcional();
  const corrigeKm = usuario !== null && puede("corregirKilometraje", usuario);
  return procesar(anterior, formData, camposDevolucion(aplicaAnticipo === true, corrigeKm), "gestionarAlquileres", async (datos, supabase) => {
    if (!esUuid(id)) return INVALIDA;
    const { adicionales, errores } = leerAdicionales(datos);
    if (Object.keys(errores).length > 0) return fallo("Revise los campos marcados.", errores);
    const anticipo = texto(datos.aplicar_anticipo);
    const { error } = await supabase.rpc("devolver_alquiler", {
      p_alquiler_id: id,
      p_km_regreso: Number(datos.km),
      p_combustible: datos.combustible as NivelCombustible,
      p_notas: opcional(texto(datos.notas)),
      p_adicionales: adicionales,
      ...(anticipo !== null && Number(anticipo) > 0 ? { p_aplicar_anticipo: decimal(anticipo) } : {}),
      ...(corrigeKm && texto(datos.motivo_km) ? { p_motivo_correccion_km: String(datos.motivo_km) } : {}),
    });
    if (error) return traducir(error);
    return { destino: `${ruta(id)}?devuelto=1` };
  });
}

export async function cancelarAlquiler(id: string, anterior: EstadoFormulario, formData: FormData): Promise<EstadoFormulario> {
  return procesar(anterior, formData, camposCancelarAlquiler(), "gestionarAlquileres", async (datos, supabase) => {
    if (!esUuid(id)) return INVALIDA;
    if (datos.confirmar !== true) return fallo("Revise los campos marcados.", { confirmar: "Marque la casilla para confirmar." });
    const { error } = await supabase.rpc("cancelar_alquiler", { p_alquiler_id: id, p_motivo: String(datos.motivo) });
    if (error) return traducir(error);
    return { destino: `${ruta(id)}?cancelado=1` };
  });
}

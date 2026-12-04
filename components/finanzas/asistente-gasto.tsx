"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import type { Campo } from "@/lib/catalogos/definiciones";
import type { EstadoFormulario } from "@/lib/catalogos/estado";
import { CampoFormulario } from "@/components/catalogos/formulario-catalogo";
import { useHidratado } from "@/components/use-hidratado";

type Accion = (anterior: EstadoFormulario, formData: FormData) => Promise<EstadoFormulario>;

export type TipoGasto = "proveedor" | "empleado" | "conductor" | "otro";
type Pago = "todo" | "abono" | "pendiente";

const TIPOS: { valor: TipoGasto; titulo: string; detalle: string }[] = [
  { valor: "proveedor", titulo: "Compra o servicio de un proveedor", detalle: "Combustible, repuestos, taller, servicios…" },
  { valor: "empleado", titulo: "Salario o bono de un empleado", detalle: "Personal de oficina y otros empleados" },
  { valor: "conductor", titulo: "Pago a un conductor", detalle: "Salario, remuneración o bono" },
  { valor: "otro", titulo: "Otro gasto", detalle: "Sin proveedor ni persona a quien pagar" },
];

const PAGOS: { valor: Pago; titulo: string }[] = [
  { valor: "todo", titulo: "Sí, se pagó todo" },
  { valor: "abono", titulo: "Se pagó una parte (abono)" },
  { valor: "pendiente", titulo: "No, queda pendiente" },
];

const DESTINATARIO: Partial<Record<TipoGasto, { nombre: string; etiqueta: string }>> = {
  proveedor: { nombre: "proveedor_id", etiqueta: "Proveedor" },
  empleado: { nombre: "empleado_id", etiqueta: "Empleado" },
  conductor: { nombre: "conductor_id", etiqueta: "Conductor" },
};

/**
 * Registro de un gasto en tres pasos: qué se pagó (elige destinatario y
 * categoría), los datos y si ya se pagó. Envía los mismos campos que el
 * formulario general a la misma acción del servidor, que vuelve a validarlos.
 */
export function AsistenteGasto({
  campos,
  accion,
  estadoInicial,
  idempotencia,
  hoy,
  tipoInicial,
  categoriasPersonal,
  rutaCancelar,
}: {
  campos: readonly Campo[];
  accion: Accion;
  estadoInicial: EstadoFormulario;
  idempotencia: string;
  hoy: string;
  tipoInicial: TipoGasto | null;
  /** Categoría que se propone al pagar a una persona (Salarios). */
  categoriasPersonal: string | null;
  rutaCancelar: string;
}) {
  const [estado, despachar, pendiente] = useActionState(accion, estadoInicial);
  const hidratado = useHidratado();
  const [tipo, setTipo] = useState<TipoGasto | null>(tipoInicial);
  const [pago, setPago] = useState<Pago>("todo");
  const campo = (nombre: string) => campos.find((c) => c.nombre === nombre);
  const valor = (nombre: string, predeterminado = "") => estado.valores[nombre] ?? predeterminado;

  const pintar = (nombre: string, cambios: Partial<Campo> = {}, predeterminado?: string) => {
    const definicion = campo(nombre);
    if (!definicion) return null;
    return (
      <CampoFormulario
        key={`${nombre}-${tipo}-${estado.revision}`}
        campo={{ ...definicion, ...cambios }}
        valor={valor(nombre, predeterminado ?? "")}
        error={estado.errores[nombre]}
        hoy={hoy}
        prefijo=""
      />
    );
  };

  const destinatario = tipo ? DESTINATARIO[tipo] : undefined;
  const persona = tipo === "empleado" || tipo === "conductor";

  function enviar(formData: FormData) {
    // «Se pagó todo»: el pago es el importe completo. «Pendiente»: sin pago.
    if (pago === "todo") formData.set("pago_monto", String(formData.get("monto") ?? ""));
    if (pago === "pendiente") {
      for (const nombre of ["pago_monto", "pago_cuenta_dinero_id", "pago_metodo", "pago_referencia"]) formData.delete(nombre);
    }
    despachar(formData);
  }

  return (
    <form action={enviar} className="flex flex-col gap-6" noValidate>
      <input type="hidden" name="idempotencia" value={idempotencia} />

      <fieldset className="flex flex-col gap-3">
        <legend className="mb-3 font-semibold">1. ¿Qué se pagó?</legend>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {TIPOS.map((opcion) => (
            <label
              key={opcion.valor}
              className={`tarjeta flex cursor-pointer items-start gap-3 p-3 ${tipo === opcion.valor ? "border-[var(--foco)] bg-[var(--neutro-fondo)]" : ""}`}
            >
              <input
                type="radio"
                name="tipo_gasto"
                value={opcion.valor}
                checked={tipo === opcion.valor}
                onChange={() => setTipo(opcion.valor)}
                className="mt-1 h-4 w-4"
              />
              <span>
                <span className="block font-medium">{opcion.titulo}</span>
                <span className="block text-sm texto-tenue">{opcion.detalle}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      {tipo && (
        <>
          <fieldset className="flex flex-col gap-3 border-t border-borde pt-5">
            <legend className="mb-3 font-semibold">2. Datos del gasto</legend>
            <div className="grid grid-cols-1 gap-x-5 gap-y-4 sm:grid-cols-2">
              {destinatario && pintar(destinatario.nombre, { etiqueta: destinatario.etiqueta, requerido: persona, ayuda: persona ? undefined : "Opcional." })}
              {pintar("concepto", {
                ayuda: persona ? "Indique el período o el servicio, p. ej.: «Salario de noviembre»." : undefined,
              }, persona && !estado.valores.concepto ? (tipo === "empleado" ? "Pago de salario" : "Remuneración de conductor") : undefined)}
              {pintar("monto")}
              {pintar(
                "categoria_id",
                { ayuda: persona ? "Propuesta: Salarios. Elija Bonos si es un bono." : undefined },
                persona ? (categoriasPersonal ?? "") : undefined,
              )}
              {pintar("actividad", {}, tipo === "empleado" ? "general" : undefined)}
              {pintar("fecha", {}, hoy)}
              {pintar("vencimiento")}
              {pintar("notas")}
            </div>
          </fieldset>

          <fieldset className="flex flex-col gap-3 border-t border-borde pt-5">
            <legend className="mb-3 font-semibold">3. ¿Ya se pagó?</legend>
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              {PAGOS.map((opcion) => (
                <label key={opcion.valor} className={`boton ${pago === opcion.valor ? "boton-primario" : "boton-secundario"} cursor-pointer`}>
                  <input type="radio" name="estado_pago" value={opcion.valor} checked={pago === opcion.valor} onChange={() => setPago(opcion.valor)} className="sr-only" />
                  {opcion.titulo}
                </label>
              ))}
            </div>
            {pago === "pendiente" ? (
              <p className="text-sm texto-tenue">El gasto queda por pagar. Podrá registrar los pagos o abonos desde su ficha.</p>
            ) : (
              <div className="grid grid-cols-1 gap-x-5 gap-y-4 sm:grid-cols-2">
                {pago === "abono" && pintar("pago_monto", { etiqueta: "Importe pagado ahora", requerido: true, seccion: undefined, ayuda: "Lo restante queda pendiente." })}
                {pintar("pago_cuenta_dinero_id", { requerido: true, seccion: undefined })}
                {pintar("pago_metodo", { seccion: undefined }, "efectivo")}
                {pintar("pago_referencia", { seccion: undefined })}
              </div>
            )}
          </fieldset>
        </>
      )}

      {estado.error && (
        <p role="alert" className={`aviso ${Object.keys(estado.errores).length > 0 ? "aviso-advertencia" : "aviso-error"}`}>
          {estado.error}
        </p>
      )}

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <Link href={rutaCancelar} className="boton boton-secundario">
          Cancelar
        </Link>
        <button type="submit" className="boton boton-primario" disabled={pendiente || !hidratado || !tipo}>
          {pendiente ? "Guardando…" : "Registrar gasto"}
        </button>
      </div>
    </form>
  );
}

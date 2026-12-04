"use client";

import { useActionState, useState } from "react";
import type { EstadoPermisos } from "@/lib/permisos/estado";
import { useHidratado } from "@/components/use-hidratado";

type Accion = (anterior: EstadoPermisos, formData: FormData) => Promise<EstadoPermisos>;

const ESTADO_INICIAL: EstadoPermisos = { revision: 0, error: null };

/** Sucursal del usuario: una fija, o todas (elige en la barra). */
export function FormularioSucursal({
  accion,
  opciones,
  actual,
}: {
  accion: Accion;
  opciones: { id: string; nombre: string }[];
  actual: string | null;
}) {
  const [estado, despachar, pendiente] = useActionState(accion, ESTADO_INICIAL);
  const hidratado = useHidratado();
  const [valor, setValor] = useState(actual ?? "");
  const cambio = valor !== (actual ?? "");

  return (
    <form action={despachar} className="tarjeta flex flex-col gap-3 p-4 sm:flex-row sm:items-end">
      <div className="campo min-w-0 flex-1">
        <label htmlFor="sucursal-usuario" className="campo-etiqueta">
          Sucursal
        </label>
        <select
          id="sucursal-usuario"
          name="sucursal"
          className="entrada"
          value={valor}
          onChange={(evento) => setValor(evento.target.value)}
        >
          <option value="">Todas (administración general)</option>
          {opciones.map((opcion) => (
            <option key={opcion.id} value={opcion.id}>
              {opcion.nombre}
            </option>
          ))}
        </select>
        <p className="campo-ayuda">
          Con una sucursal, el usuario solo ve y registra datos de esa sucursal. Con «Todas», elige cuál ver en la
          barra lateral.
        </p>
      </div>
      <button type="submit" className="boton boton-primario" disabled={!cambio || pendiente || !hidratado}>
        {pendiente ? "Guardando…" : "Guardar sucursal"}
      </button>
      {estado.error && (
        <p role="alert" className="aviso aviso-error sm:basis-full">
          {estado.error}
        </p>
      )}
    </form>
  );
}

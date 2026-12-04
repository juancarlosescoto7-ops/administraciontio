"use client";

import { useActionState } from "react";
import type { EstadoEliminarUsuario } from "@/lib/usuarios/estado";
import { Dialogo } from "@/components/dialogo";
import { useHidratado } from "@/components/use-hidratado";

type Accion = (anterior: EstadoEliminarUsuario, formData: FormData) => Promise<EstadoEliminarUsuario>;

const ESTADO_INICIAL: EstadoEliminarUsuario = { revision: 0, error: null };

/**
 * Eliminación definitiva de un usuario (solo desarrollador). La base la
 * rechaza si el usuario ya registró operaciones: entonces se desactiva.
 */
export function EliminarUsuario({ accion, nombre }: { accion: Accion; nombre: string }) {
  const [estado, despachar, pendiente] = useActionState(accion, ESTADO_INICIAL);
  const hidratado = useHidratado();

  return (
    <Dialogo
      titulo={`Eliminar a ${nombre}`}
      textoBoton="Eliminar usuario"
      icono="alerta"
      peligro
      abierto={estado.error !== null}
      descripcion="Borra la cuenta y su acceso. No se puede deshacer."
    >
      <form action={despachar} className="flex flex-col gap-4">
        <p className="text-sm">
          Solo se puede eliminar un usuario que no haya registrado operaciones ni cambios. Si ya los tiene, desactívelo
          para conservar quién hizo cada movimiento.
        </p>
        <div className="campo">
          <label htmlFor="motivo-eliminar" className="campo-etiqueta">
            Motivo <span aria-hidden="true">*</span>
          </label>
          <textarea id="motivo-eliminar" name="motivo" className="entrada" rows={2} maxLength={300} required />
          <p className="campo-ayuda">Queda en la bitácora.</p>
        </div>
        {estado.error && (
          <p role="alert" className="aviso aviso-error">
            {estado.error}
          </p>
        )}
        <div className="flex justify-end">
          <button type="submit" className="boton boton-peligro" disabled={pendiente || !hidratado}>
            {pendiente ? "Eliminando…" : "Eliminar definitivamente"}
          </button>
        </div>
      </form>
    </Dialogo>
  );
}

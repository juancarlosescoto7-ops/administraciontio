"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { elegirSucursal } from "@/lib/sucursales/acciones";

export type DatosSucursal =
  | { tipo: "fija"; nombre: string }
  | { tipo: "eleccion"; opciones: { id: string; nombre: string }[]; actual: string | null };

/**
 * Sucursal de trabajo. Quien tiene una fija solo la ve; quien ve todas elige
 * una para filtrar todo el sistema (listados, panel, informes) y para indicar
 * dónde se registra lo nuevo.
 */
export function SelectorSucursal({ datos }: { datos: DatosSucursal }) {
  const router = useRouter();
  const [pendiente, iniciar] = useTransition();
  const [error, setError] = useState<string | null>(null);

  if (datos.tipo === "fija") {
    return (
      <p className="solo-amplio rounded-lg border border-borde px-3 py-2 text-sm">
        <span className="texto-tenue">Sucursal: </span>
        <span className="font-semibold">{datos.nombre}</span>
      </p>
    );
  }

  return (
    <div className="solo-amplio flex flex-col gap-1">
      <label htmlFor="selector-sucursal" className="text-xs font-medium texto-tenue">
        Sucursal
      </label>
      <select
        id="selector-sucursal"
        className="entrada"
        value={datos.actual ?? ""}
        disabled={pendiente}
        onChange={(evento) => {
          const valor = evento.target.value;
          setError(null);
          iniciar(async () => {
            const resultado = await elegirSucursal(valor);
            if (resultado.error) setError(resultado.error);
            else router.refresh();
          });
        }}
      >
        <option value="">Todas las sucursales</option>
        {datos.opciones.map((opcion) => (
          <option key={opcion.id} value={opcion.id}>
            {opcion.nombre}
          </option>
        ))}
      </select>
      {error && (
        <p role="alert" className="campo-error">
          {error}
        </p>
      )}
    </div>
  );
}

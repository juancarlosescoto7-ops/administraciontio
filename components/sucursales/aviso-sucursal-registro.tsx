"use client";

import { usePathname } from "next/navigation";
import { SelectorSucursal, type DatosSucursal } from "@/components/sucursales/selector-sucursal";

/** Pantallas de alta: la sucursal donde queda lo registrado importa. */
const PATRON_REGISTRO = /\/(nuevo|nueva|urgente|transferir)$/;

/**
 * Para quien ve todas las sucursales: en cada formulario de registro dice en
 * qué sucursal quedará lo nuevo y, si está en «Todas», pide elegirla antes de
 * llenar el formulario (la base rechazaría el registro).
 */
export function AvisoSucursalRegistro({ datos }: { datos: DatosSucursal }) {
  const ruta = usePathname();
  if (datos.tipo !== "eleccion" || !PATRON_REGISTRO.test(ruta)) return null;
  const elegida = datos.opciones.find((opcion) => opcion.id === datos.actual);
  if (elegida) {
    return (
      <p role="status" className="aviso aviso-info mb-4 text-sm">
        Se registrará en la sucursal <span className="font-semibold">{elegida.nombre}</span>. Puede cambiarla en el selector «Sucursal» del menú.
      </p>
    );
  }
  return (
    <div role="alert" className="aviso aviso-advertencia mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <p>Está viendo todas las sucursales. Antes de registrar, elija en qué sucursal quedará:</p>
      <div className="sm:w-64">
        <SelectorSucursal datos={datos} />
      </div>
    </div>
  );
}

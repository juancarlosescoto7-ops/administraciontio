"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Icono } from "@/components/iconos";

/** Páginas donde el botón estorba: el propio cobro y las hojas imprimibles. */
function oculto(ruta: string): boolean {
  return ruta.startsWith("/finanzas/cobros/nuevo") || /\/(recibo|contrato|plan-pagos)$/.test(ruta) || ruta.startsWith("/comprobantes/");
}

/** En el teléfono y la tableta, «Registrar cobro» siempre a mano (abajo a la derecha). */
export function BotonCobroMovil() {
  const ruta = usePathname();
  if (oculto(ruta)) return null;
  return (
    <Link
      href="/finanzas/cobros/nuevo"
      className="boton boton-primario fixed right-4 bottom-4 z-30 rounded-full px-5 py-3 shadow-lg print:hidden xl:hidden"
      aria-label="Registrar cobro"
    >
      <Icono nombre="dinero" />
      Cobrar
    </Link>
  );
}

"use client";

import { useSearchParams } from "next/navigation";
import { Notificacion } from "@/components/notificacion";

const PATRON_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Tras un cobro iniciado desde un servicio o cliente (?cobro=<id>): aviso con su recibo. */
export function AvisoCobro() {
  const parametros = useSearchParams();
  const cobro = parametros.get("cobro");
  if (!cobro || !PATRON_UUID.test(cobro)) return null;
  return (
    <Notificacion
      mensaje="Cobro registrado."
      duracion={12000}
      enlace={{ href: `/finanzas/cobros/${cobro}/recibo`, etiqueta: "Imprimir recibo" }}
    />
  );
}

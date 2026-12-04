import { notFound } from "next/navigation";
import { Suspense, type ReactNode } from "react";
import { requerirUsuario } from "@/lib/auth/sesion";
import { importeEnLetras } from "@/lib/bonos/lineas";
import { esUuid } from "@/lib/catalogos/presentacion";
import { ETIQUETAS_METODO } from "@/lib/finanzas/definiciones";
import { aCentavos } from "@/lib/finanzas/montos";
import { formatearFecha, formatearFechaHora, formatearMoneda } from "@/lib/formato";
import { createClient } from "@/lib/supabase/server";
import { Cargando, Encabezado } from "@/components/encabezado";
import { MarcaLogo } from "@/components/marca";
import { BotonImprimir } from "@/components/membresias/imprimir";

/** Número visible del recibo: los primeros 8 caracteres del identificador del cobro. */
function numeroRecibo(id: string): string {
  return id.slice(0, 8).toUpperCase();
}

export default function PaginaRecibo({ params }: PageProps<"/finanzas/cobros/[id]/recibo">) {
  return (
    <Suspense fallback={<Cargando />}>
      <Contenido params={params} />
    </Suspense>
  );
}

/**
 * Recibo imprimible de un cobro a cliente. Solo presenta datos ya registrados:
 * imprimirlo no crea cargos, cobros ni asientos.
 */
async function Contenido({ params }: Pick<PageProps<"/finanzas/cobros/[id]/recibo">, "params">) {
  await requerirUsuario();
  const { id } = await params;
  if (!esUuid(id)) notFound();

  const supabase = await createClient();
  const [{ data: cobro, error }, { data: registro }, { data: aplicaciones }] = await Promise.all([
    supabase.from("saldos_cobros").select("*").eq("id", id).maybeSingle(),
    supabase.from("cobros_cliente").select("creado_por").eq("id", id).maybeSingle(),
    supabase
      .from("aplicaciones_cobro")
      .select("id, monto, estado, cargos_cliente!aplicaciones_cobro_cargo_fkey(concepto)")
      .eq("cobro_id", id)
      .eq("estado", "vigente")
      .order("created_at"),
  ]);
  if (error) throw new Error("No se pudo consultar el cobro.");
  if (!cobro?.id || !cobro.cliente_id) notFound();

  const [{ data: cliente }, { data: saldo }, { data: autor }] = await Promise.all([
    supabase.from("clientes").select("nombre, identificacion, telefono").eq("id", cobro.cliente_id).maybeSingle(),
    supabase.from("saldos_clientes").select("pendiente, saldo_a_favor").eq("cliente_id", cobro.cliente_id).maybeSingle(),
    registro?.creado_por ? supabase.from("perfiles").select("nombre").eq("id", registro.creado_por).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  const reversado = cobro.estado === "reversado";
  const numero = numeroRecibo(cobro.id);

  return (
    <>
      <Encabezado
        titulo={`Recibo ${numero}`}
        volver={{ href: `/finanzas/cobros/${id}`, etiqueta: "Cobro" }}
        acciones={<BotonImprimir />}
        className="mb-6 print:hidden"
      />
      <article className="contrato-imprimible tarjeta mx-auto flex max-w-2xl flex-col gap-5 p-6 sm:p-8" data-recibo>
        <header className="flex flex-wrap items-start justify-between gap-4">
          <MarcaLogo alto={52} />
          <div className="text-right">
            <p className="text-lg font-semibold tracking-tight">Recibo de cobro</p>
            <p className="font-mono text-base" data-numero-recibo>
              N.º {numero}
            </p>
            <p className="text-sm">Fecha: {formatearFecha(cobro.fecha)}</p>
          </div>
        </header>

        {reversado && (
          <p className="rounded border-2 border-current p-3 text-center font-semibold uppercase text-[var(--peligro)]">
            Cobro reversado el {formatearFechaHora(cobro.reversado_en)}: este recibo no es válido.
            {cobro.motivo_reverso && <span className="block text-sm font-normal normal-case">Motivo: {cobro.motivo_reverso}</span>}
          </p>
        )}

        <div className="rounded-lg border border-borde p-4 text-center">
          <p className="text-sm texto-tenue">Importe recibido</p>
          <p className="text-3xl font-semibold tabular-nums" data-importe-recibo>
            {formatearMoneda(cobro.monto)}
          </p>
          <p className="mt-1 text-sm">{importeEnLetras(aCentavos(cobro.monto) ?? 0)}</p>
        </div>

        <dl className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
          <Fila etiqueta="Recibimos de" valor={cliente?.nombre ?? cobro.cliente_nombre ?? "—"} />
          <Fila etiqueta="Identificación" valor={cliente?.identificacion ?? "—"} />
          <Fila etiqueta="Forma de pago" valor={`${cobro.metodo ? ETIQUETAS_METODO[cobro.metodo] : "—"}${cobro.referencia ? ` · Ref. ${cobro.referencia}` : ""}`} />
          <Fila etiqueta="Ingresó a" valor={cobro.cuenta_nombre ?? "—"} />
          <Fila etiqueta="Registrado" valor={`${formatearFechaHora(cobro.created_at)}${autor?.nombre ? ` por ${autor.nombre}` : ""}`} />
        </dl>

        <div>
          <p className="mb-2 text-sm font-semibold">Aplicado a</p>
          {aplicaciones?.length ? (
            <table className="tabla text-sm">
              <thead>
                <tr>
                  <th scope="col">Concepto</th>
                  <th scope="col" className="text-right">
                    Importe
                  </th>
                </tr>
              </thead>
              <tbody>
                {aplicaciones.map((aplicacion) => (
                  <tr key={aplicacion.id}>
                    <td>{aplicacion.cargos_cliente?.concepto ?? "Cargo"}</td>
                    <td className="text-right tabular-nums">{formatearMoneda(aplicacion.monto)}</td>
                  </tr>
                ))}
                {Number(cobro.disponible ?? 0) > 0 && (
                  <tr>
                    <td>Queda como saldo a favor (anticipo)</td>
                    <td className="text-right tabular-nums">{formatearMoneda(cobro.disponible)}</td>
                  </tr>
                )}
              </tbody>
            </table>
          ) : (
            <p className="text-sm">Anticipo: el importe queda como saldo a favor del cliente.</p>
          )}
        </div>

        {saldo && !reversado && (
          <p className="text-sm">
            Saldo del cliente al imprimir: pendiente {formatearMoneda(saldo.pendiente)} · a favor {formatearMoneda(saldo.saldo_a_favor)}.
          </p>
        )}

        <div className="mt-10 grid grid-cols-1 gap-10 sm:grid-cols-2">
          <Firma texto="Recibido por" nombre={autor?.nombre ?? null} />
          <Firma texto="Entregado por (cliente)" nombre={cliente?.nombre ?? null} />
        </div>
        <p className="text-center text-xs texto-tenue">Recibo interno de cobro. No es factura fiscal.</p>
      </article>
    </>
  );
}

function Fila({ etiqueta, valor }: { etiqueta: string; valor: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <dt className="text-sm texto-tenue">{etiqueta}</dt>
      <dd className="font-medium break-words">{valor}</dd>
    </div>
  );
}

function Firma({ texto, nombre }: { texto: string; nombre: string | null }) {
  return (
    <div className="flex flex-col items-center gap-1 text-sm">
      <span className="h-12 w-full border-b border-current" aria-hidden="true" />
      <span className="font-medium">{texto}</span>
      {nombre && <span className="texto-tenue">{nombre}</span>}
    </div>
  );
}

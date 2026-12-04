import Link from "next/link";
import { ETIQUETAS_ESTADO_ALQUILER } from "@/lib/alquileres/definiciones";
import { ETIQUETAS_ESTADO_TRASLADO } from "@/lib/ambulancias/definiciones";
import { rutaPermitida } from "@/lib/auth/permisos";
import { puede } from "@/lib/auth/roles";
import type { UsuarioActual } from "@/lib/auth/sesion";
import { INTENCIONES, permitida } from "@/lib/busqueda/intencion";
import { rutaNuevoCobro } from "@/lib/finanzas/enlaces";
import { ETIQUETAS_METODO } from "@/lib/finanzas/definiciones";
import { formatearFecha, formatearFechaHora, formatearMoneda } from "@/lib/formato";
import { createClient } from "@/lib/supabase/server";
import { ETIQUETAS_ESTADO_TRANSPORTE } from "@/lib/transportes/definiciones";
import { Icono } from "@/components/iconos";
import { InsigniaFinanciera, ResumenImportes } from "@/components/finanzas/resumen";
import { InsigniaMembresia } from "@/components/membresias/insignia";
import { InsigniaEstado } from "@/components/operaciones";

const LIMITE = 6;

type Servicio = { id: string; momento: string; titulo: string; detalle: string; estado: string | null; etiquetas: Record<string, string>; href: string };

/**
 * Vista completa del cliente: saldo, acciones frecuentes ya con el cliente
 * elegido, membresías, últimos servicios y cobros. Cada página de destino
 * vuelve a validar permisos; aquí solo se ocultan los que el usuario no tiene.
 */
export async function FichaCliente({ clienteId, activo, usuario }: { clienteId: string; activo: boolean; usuario: UsuarioActual }) {
  const supabase = await createClient();
  const ver = (href: string) => rutaPermitida(usuario, href.split("?")[0]);
  const [{ data: saldo }, membresias, traslados, alquileres, transportes, cobros] = await Promise.all([
    supabase.from("saldos_clientes").select("pendiente, saldo_a_favor").eq("cliente_id", clienteId).maybeSingle(),
    ver("/membresias")
      ? supabase.from("saldos_membresias").select("id, plan_nombre, estado, pendiente, vencido").eq("cliente_id", clienteId).order("created_at", { ascending: false })
      : null,
    ver("/ambulancias")
      ? supabase.from("saldos_traslados").select("id, inicio_previsto, origen, destino, estado, paciente").eq("cliente_id", clienteId).order("inicio_previsto", { ascending: false }).limit(LIMITE)
      : null,
    ver("/alquileres")
      ? supabase.from("saldos_alquileres").select("id, entrega_prevista, vehiculo_nombre, estado").eq("cliente_id", clienteId).order("entrega_prevista", { ascending: false }).limit(LIMITE)
      : null,
    ver("/transportes")
      ? supabase.from("saldos_transportes").select("id, inicio_previsto, origen, destino, estado").eq("cliente_id", clienteId).order("inicio_previsto", { ascending: false }).limit(LIMITE)
      : null,
    ver("/finanzas/cobros")
      ? supabase.from("saldos_cobros").select("id, fecha, metodo, monto, estado").eq("cliente_id", clienteId).order("fecha", { ascending: false }).order("created_at", { ascending: false }).limit(5)
      : null,
  ]);

  const pendiente = Number(saldo?.pendiente ?? 0);
  const volver = `/clientes/${clienteId}`;
  const acciones = [
    ...(puede("registrarCobro", usuario) ? [{ href: rutaNuevoCobro(clienteId, { volver, monto: pendiente > 0 ? pendiente : null }), etiqueta: "Registrar cobro", icono: "dinero" as const, principal: true }] : []),
    ...(activo
      ? INTENCIONES.filter((i) => i.clave !== "cobro" && i.clave !== "cuenta" && permitida(i, usuario)).map((i) => ({
          href: i.paraCliente(clienteId),
          etiqueta: i.etiqueta,
          icono: i.icono,
          principal: false,
        }))
      : []),
    { href: `/finanzas/pendientes/${clienteId}`, etiqueta: "Estado de cuenta", icono: "finanzas" as const, principal: false },
  ].filter((accion) => ver(accion.href));

  const servicios: Servicio[] = [
    ...(traslados?.data ?? []).flatMap((t) =>
      t.id && t.inicio_previsto
        ? [{ id: t.id, momento: t.inicio_previsto, titulo: `Traslado${t.paciente ? ` · ${t.paciente}` : ""}`, detalle: [t.origen, t.destino].filter(Boolean).join(" → "), estado: t.estado, etiquetas: ETIQUETAS_ESTADO_TRASLADO, href: `/ambulancias/${t.id}` }]
        : [],
    ),
    ...(alquileres?.data ?? []).flatMap((a) =>
      a.id && a.entrega_prevista
        ? [{ id: a.id, momento: a.entrega_prevista, titulo: "Alquiler", detalle: a.vehiculo_nombre ?? "", estado: a.estado, etiquetas: ETIQUETAS_ESTADO_ALQUILER, href: `/alquileres/${a.id}` }]
        : [],
    ),
    ...(transportes?.data ?? []).flatMap((t) =>
      t.id && t.inicio_previsto
        ? [{ id: t.id, momento: t.inicio_previsto, titulo: "Transporte", detalle: [t.origen, t.destino].filter(Boolean).join(" → "), estado: t.estado, etiquetas: ETIQUETAS_ESTADO_TRANSPORTE, href: `/transportes/${t.id}` }]
        : [],
    ),
  ]
    .sort((a, b) => b.momento.localeCompare(a.momento))
    .slice(0, LIMITE);

  return (
    <div className="mb-6 flex flex-col gap-6">
      <ResumenImportes
        importes={[
          { etiqueta: "Debe (pendiente)", valor: saldo?.pendiente ?? 0, destacado: pendiente > 0 },
          { etiqueta: "Saldo a favor", valor: saldo?.saldo_a_favor ?? 0, ayuda: "Anticipos sin aplicar" },
        ]}
      />

      {acciones.length > 0 && (
        <nav aria-label="Acciones para este cliente" className="-mt-2 flex flex-wrap gap-2">
          {acciones.map((accion) => (
            <Link key={accion.href} href={accion.href} className={`boton ${accion.principal ? "boton-primario" : "boton-secundario"}`}>
              <Icono nombre={accion.icono} />
              {accion.etiqueta}
            </Link>
          ))}
        </nav>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {membresias && (
          <Bloque titulo="Membresías" vacio="No tiene membresías." error={membresias.error !== null}>
            {(membresias.data ?? []).map((m) =>
              m.id ? (
                <li key={m.id}>
                  <Link href={`/membresias/${m.id}`} className="fila-enlace flex items-center justify-between gap-3 px-4 py-2.5">
                    <span className="min-w-0">
                      <span className="block font-medium break-words">{m.plan_nombre}</span>
                      <span className="block text-xs texto-tenue">
                        {Number(m.pendiente ?? 0) > 0 ? `Debe ${formatearMoneda(m.pendiente)}` : "Al día"}
                        {Number(m.vencido ?? 0) > 0 ? ` · vencido ${formatearMoneda(m.vencido)}` : ""}
                      </span>
                    </span>
                    <InsigniaMembresia estado={m.estado} />
                  </Link>
                </li>
              ) : null,
            )}
          </Bloque>
        )}

        {(traslados || alquileres || transportes) && (
          <Bloque
            titulo="Últimos servicios"
            vacio="No tiene servicios registrados."
            error={[traslados, alquileres, transportes].some((r) => r?.error)}
            cantidad={servicios.length}
          >
            {servicios.map((s) => (
              <li key={s.href}>
                <Link href={s.href} className="fila-enlace flex items-center justify-between gap-3 px-4 py-2.5">
                  <span className="min-w-0">
                    <span className="block font-medium break-words">{s.titulo}</span>
                    <span className="block text-xs texto-tenue break-words">
                      {formatearFechaHora(s.momento)}
                      {s.detalle ? ` · ${s.detalle}` : ""}
                    </span>
                  </span>
                  <InsigniaEstado estado={s.estado} etiquetas={s.etiquetas} finales={["completado", "devuelto", "cancelado"]} />
                </Link>
              </li>
            ))}
          </Bloque>
        )}

        {cobros && (
          <Bloque titulo="Últimos cobros" vacio="No tiene cobros registrados." error={cobros.error !== null}>
            {(cobros.data ?? []).map((c) =>
              c.id ? (
                <li key={c.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                  <Link href={`/finanzas/cobros/${c.id}`} className="min-w-0 hover:underline">
                    <span className="block font-medium tabular-nums">{formatearMoneda(c.monto)}</span>
                    <span className="block text-xs texto-tenue">
                      {formatearFecha(c.fecha)} · {c.metodo ? ETIQUETAS_METODO[c.metodo] : "—"}
                    </span>
                  </Link>
                  <span className="flex shrink-0 items-center gap-3">
                    <InsigniaFinanciera estado={c.estado} />
                    <Link href={`/finanzas/cobros/${c.id}/recibo`} className="text-sm text-enlace hover:underline">
                      Recibo
                    </Link>
                  </span>
                </li>
              ) : null,
            )}
          </Bloque>
        )}
      </div>
    </div>
  );
}

function Bloque({
  titulo,
  vacio,
  error,
  cantidad,
  children,
}: {
  titulo: string;
  vacio: string;
  error: boolean;
  cantidad?: number;
  children: React.ReactNode;
}) {
  const hijos = Array.isArray(children) ? children.filter(Boolean) : children ? [children] : [];
  const vacia = cantidad === undefined ? hijos.length === 0 : cantidad === 0;
  return (
    <section className="tarjeta overflow-hidden">
      <h2 className="border-b border-borde px-4 py-3 font-semibold">{titulo}</h2>
      {error ? (
        <p role="alert" className="px-4 py-3 text-sm aviso-error">
          No se pudo cargar.
        </p>
      ) : vacia ? (
        <p className="px-4 py-3 text-sm texto-tenue">{vacio}</p>
      ) : (
        <ul className="divide-y divide-[var(--borde)]">{children}</ul>
      )}
    </section>
  );
}

import Link from "next/link";
import { ETIQUETAS_ACTIVIDAD } from "@/lib/finanzas/definiciones";
import { sumarMontos } from "@/lib/finanzas/montos";
import { formatearFecha, formatearMoneda } from "@/lib/formato";
import { diasDesde, sumarDias, tramoMesAnterior, variacion } from "@/lib/panel";
import { createClient } from "@/lib/supabase/server";
import type { Database } from "@/lib/supabase/tipos-bd";

// Bloques del inicio para quien dirige la empresa (vista del dueño). Solo
// leen datos: los mismos cálculos de Reportes, por actividad, cuenta,
// sucursal, deudor y vencimiento. Cada consulta queda sujeta a la RLS.

type Actividad = Database["public"]["Enums"]["actividad"];
const ORDEN_ACTIVIDADES: Actividad[] = ["ambulancias", "alquileres", "transportes", "general"];

function Falla({ texto }: { texto: string }) {
  return (
    <p role="alert" className="aviso aviso-error mx-5 mb-5">
      {texto}
    </p>
  );
}

function Vacio({ texto }: { texto: string }) {
  return <p className="px-5 pb-5 text-sm texto-tenue">{texto}</p>;
}

/** Ingresos, gastos y resultado del mes por actividad, contra el mismo tramo del mes anterior. */
export async function ResultadoPorActividad({ desde, hasta, hoy }: { desde: string; hasta: string; hoy: string }) {
  const supabase = await createClient();
  const anterior = tramoMesAnterior(hoy);
  const [actual, previo] = await Promise.all([
    supabase.rpc("reporte_resultados_actividad", { p_desde: desde, p_hasta: hasta }),
    supabase.rpc("reporte_resultados_actividad", { p_desde: anterior.desde, p_hasta: anterior.hasta }),
  ]);
  if (actual.error || previo.error) return <Falla texto="No se pudo calcular el resultado por actividad." />;

  const filas = ORDEN_ACTIVIDADES.map((actividad) => {
    const a = actual.data?.find((f) => f.actividad === actividad);
    const p = previo.data?.find((f) => f.actividad === actividad);
    return {
      actividad,
      ingresos: Number(a?.ingresos ?? 0),
      gastos: Number(a?.gastos ?? 0),
      resultado: Number(a?.resultado ?? 0),
      anterior: Number(p?.resultado ?? 0),
    };
  });
  const total = {
    ingresos: Number(sumarMontos(filas.map((f) => f.ingresos))),
    gastos: Number(sumarMontos(filas.map((f) => f.gastos))),
    resultado: Number(sumarMontos(filas.map((f) => f.resultado))),
    anterior: Number(sumarMontos(filas.map((f) => f.anterior))),
  };

  return (
    <div className="overflow-x-auto px-3 pb-3">
      <table className="tabla text-sm">
        <thead>
          <tr>
            <th scope="col">Actividad</th>
            <th scope="col" className="text-right">Ingresos</th>
            <th scope="col" className="text-right">Gastos</th>
            <th scope="col" className="text-right">Resultado</th>
            <th scope="col" className="text-right" title={`Resultado del ${formatearFecha(anterior.desde)} al ${formatearFecha(anterior.hasta)}`}>
              Mes anterior
            </th>
          </tr>
        </thead>
        <tbody>
          {filas.map((f) => (
            <tr key={f.actividad}>
              <th scope="row" className="font-medium">{ETIQUETAS_ACTIVIDAD[f.actividad]}</th>
              <td className="text-right tabular-nums">{formatearMoneda(f.ingresos)}</td>
              <td className="text-right tabular-nums">{formatearMoneda(f.gastos)}</td>
              <td className={`text-right font-semibold tabular-nums ${f.resultado < 0 ? "text-[var(--peligro)]" : ""}`}>{formatearMoneda(f.resultado)}</td>
              <td className="text-right tabular-nums texto-tenue">
                <Comparacion actual={f.resultado} anterior={f.anterior} />
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <th scope="row">Total</th>
            <td className="text-right tabular-nums">{formatearMoneda(total.ingresos)}</td>
            <td className="text-right tabular-nums">{formatearMoneda(total.gastos)}</td>
            <td className={`text-right font-semibold tabular-nums ${total.resultado < 0 ? "text-[var(--peligro)]" : ""}`}>{formatearMoneda(total.resultado)}</td>
            <td className="text-right tabular-nums">
              <Comparacion actual={total.resultado} anterior={total.anterior} />
            </td>
          </tr>
        </tfoot>
      </table>
      <p className="mt-2 px-2 text-xs texto-tenue">
        «Mes anterior»: resultado del {formatearFecha(anterior.desde)} al {formatearFecha(anterior.hasta)} (mismo tramo) y su variación. Informe gerencial; no
        es utilidad fiscal.
      </p>
    </div>
  );
}

function Comparacion({ actual, anterior }: { actual: number; anterior: number }) {
  const cambio = variacion(actual, anterior);
  return (
    <>
      {formatearMoneda(anterior)}
      {cambio && <span className="block text-xs">{cambio}</span>}
    </>
  );
}

/** Saldo de cada caja y banco activo (no solo el total). */
export async function DineroPorCuenta() {
  const supabase = await createClient();
  const { data, error } = await supabase.from("saldos_cuentas_dinero").select("id, nombre, tipo, saldo").eq("activo", true).order("nombre");
  if (error) return <Falla texto="No se pudieron cargar las cajas y bancos." />;
  if (!data?.length) return <Vacio texto="No hay cajas ni bancos activos." />;
  return (
    <ul className="flex flex-col px-3 pb-3">
      {data.map((cuenta) =>
        cuenta.id ? (
          <li key={cuenta.id}>
            <Link href={`/finanzas/cuentas/${cuenta.id}`} className="fila-enlace flex items-center justify-between gap-3 rounded-lg px-2 py-2">
              <span className="min-w-0">
                <span className="block text-sm font-medium break-words">{cuenta.nombre}</span>
                <span className="block text-xs texto-tenue">{cuenta.tipo === "banco" ? "Banco" : "Caja"}</span>
              </span>
              <span className={`font-semibold tabular-nums ${Number(cuenta.saldo) < 0 ? "text-[var(--peligro)]" : ""}`}>{formatearMoneda(cuenta.saldo)}</span>
            </Link>
          </li>
        ) : null,
      )}
      <li className="mt-1 flex items-center justify-between gap-3 border-t border-borde px-2 pt-2 text-sm">
        <span className="font-semibold">Total disponible</span>
        <span className="font-bold tabular-nums">{formatearMoneda(sumarMontos(data.map((c) => c.saldo)))}</span>
      </li>
    </ul>
  );
}

/** Cobrado hoy, dinero en cajas y por cobrar de cada sucursal (consulta por sucursal). */
export async function ComparativoSucursales({ hoy }: { hoy: string }) {
  const supabase = await createClient();
  const { data: sucursales, error } = await supabase.from("sucursales").select("id, nombre").eq("activo", true).order("orden");
  if (error) return <Falla texto="No se pudieron cargar las sucursales." />;
  if (!sucursales?.length) return <Vacio texto="No hay sucursales activas." />;

  const filas = await Promise.all(
    sucursales.map(async (sucursal) => {
      const cliente = await createClient({ sucursal: sucursal.id });
      const [cobros, cuentas, clientes] = await Promise.all([
        cliente.from("saldos_cobros").select("monto").eq("estado", "confirmado").eq("fecha", hoy),
        cliente.from("saldos_cuentas_dinero").select("saldo").eq("activo", true),
        cliente.from("saldos_clientes").select("pendiente").gt("pendiente", 0),
      ]);
      const suma = (r: { data: { [k: string]: number | string | null }[] | null; error: unknown }, campo: string) =>
        r.error ? null : sumarMontos((r.data ?? []).map((f) => f[campo]));
      return { ...sucursal, cobrado: suma(cobros, "monto"), dinero: suma(cuentas, "saldo"), porCobrar: suma(clientes, "pendiente") };
    }),
  );
  const celda = (valor: string | number | null) => (valor === null ? "No disponible" : formatearMoneda(valor));

  return (
    <div className="overflow-x-auto px-3 pb-3">
      <table className="tabla text-sm">
        <thead>
          <tr>
            <th scope="col">Sucursal</th>
            <th scope="col" className="text-right">Cobrado hoy</th>
            <th scope="col" className="text-right">En cajas y bancos</th>
            <th scope="col" className="text-right">Por cobrar</th>
          </tr>
        </thead>
        <tbody>
          {filas.map((f) => (
            <tr key={f.id}>
              <th scope="row" className="font-medium">{f.nombre}</th>
              <td className="text-right tabular-nums">{celda(f.cobrado)}</td>
              <td className="text-right tabular-nums">{celda(f.dinero)}</td>
              <td className="text-right tabular-nums">{celda(f.porCobrar)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="mt-2 px-2 text-xs texto-tenue">Para ver el detalle de una sucursal, elíjala en el selector «Sucursal» del menú.</p>
    </div>
  );
}

/** Los clientes que más deben, con la fecha de su cargo pendiente más antiguo. */
export async function MayoresDeudores({ hoy, limite = 5 }: { hoy: string; limite?: number }) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("saldos_clientes")
    .select("cliente_id, cliente_nombre, pendiente")
    .gt("pendiente", 0)
    .order("pendiente", { ascending: false })
    .limit(limite);
  if (error) return <Falla texto="No se pudieron cargar los saldos de clientes." />;
  if (!data?.length) return <Vacio texto="Ningún cliente tiene saldo pendiente." />;

  const ids = data.flatMap((c) => (c.cliente_id ? [c.cliente_id] : []));
  const { data: cargos } = await supabase
    .from("saldos_cargos")
    .select("cliente_id, fecha")
    .in("cliente_id", ids)
    .eq("estado", "vigente")
    .gt("pendiente", 0)
    .order("fecha", { ascending: true });
  const masAntiguo = new Map<string, string>();
  for (const cargo of cargos ?? []) {
    if (cargo.cliente_id && cargo.fecha && !masAntiguo.has(cargo.cliente_id)) masAntiguo.set(cargo.cliente_id, cargo.fecha);
  }

  return (
    <ul className="flex flex-col px-3 pb-3">
      {data.map((c) => {
        if (!c.cliente_id) return null;
        const desde = masAntiguo.get(c.cliente_id);
        const dias = desde ? diasDesde(desde, hoy) : null;
        return (
          <li key={c.cliente_id}>
            <Link href={`/clientes/${c.cliente_id}`} className="fila-enlace flex items-center justify-between gap-3 rounded-lg px-2 py-2">
              <span className="min-w-0">
                <span className="block text-sm font-medium break-words">{c.cliente_nombre}</span>
                {desde && (
                  <span className={`block text-xs ${dias !== null && dias > 30 ? "text-[var(--peligro)]" : "texto-tenue"}`}>
                    Debe desde el {formatearFecha(desde)} ({dias === 1 ? "1 día" : `${dias} días`})
                  </span>
                )}
              </span>
              <span className="font-semibold tabular-nums">{formatearMoneda(c.pendiente)}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** Gastos por pagar vencidos o que vencen en los próximos 7 días. */
export async function PagosPorHacer({ hoy, limite = 6 }: { hoy: string; limite?: number }) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("saldos_gastos")
    .select("id, concepto, proveedor_nombre, pendiente, vencimiento")
    .eq("estado", "registrado")
    .gt("pendiente", 0)
    .not("vencimiento", "is", null)
    .lte("vencimiento", sumarDias(hoy, 7))
    .order("vencimiento", { ascending: true })
    .limit(limite);
  if (error) return <Falla texto="No se pudieron cargar los pagos pendientes." />;
  if (!data?.length) return <Vacio texto="No hay pagos vencidos ni por vencer en los próximos 7 días." />;

  return (
    <ul className="flex flex-col px-3 pb-3">
      {data.map((g) => {
        if (!g.id || !g.vencimiento) return null;
        const vencido = g.vencimiento < hoy;
        const dias = vencido ? diasDesde(g.vencimiento, hoy) : diasDesde(hoy, g.vencimiento);
        const texto = g.vencimiento === hoy ? "Vence hoy" : vencido ? `Vencido hace ${dias === 1 ? "1 día" : `${dias} días`}` : `Vence en ${dias === 1 ? "1 día" : `${dias} días`}`;
        return (
          <li key={g.id}>
            <Link href={`/finanzas/gastos/${g.id}`} className="fila-enlace flex items-center justify-between gap-3 rounded-lg px-2 py-2">
              <span className="min-w-0">
                <span className="block text-sm font-medium break-words">{g.concepto}</span>
                <span className={`block text-xs ${vencido ? "text-[var(--peligro)]" : "texto-tenue"}`}>
                  {texto}
                  {g.proveedor_nombre ? ` · ${g.proveedor_nombre}` : ""}
                </span>
              </span>
              <span className="font-semibold tabular-nums">{formatearMoneda(g.pendiente)}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

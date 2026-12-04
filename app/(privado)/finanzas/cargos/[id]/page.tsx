import Link from "next/link";
import { rutaNuevoCobro } from "@/lib/finanzas/enlaces";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { puede } from "@/lib/auth/roles";
import { requerirUsuario } from "@/lib/auth/sesion";
import { esUuid } from "@/lib/catalogos/presentacion";
import { ETIQUETAS_ACTIVIDAD } from "@/lib/finanzas/definiciones";
import { aCentavos } from "@/lib/finanzas/montos";
import { formatearFecha, formatearFechaHora, formatearMoneda } from "@/lib/formato";
import { createClient } from "@/lib/supabase/server";
import { Cargando, Encabezado } from "@/components/encabezado";
import type { ParametrosBusqueda } from "@/components/finanzas/filtros";
import { AvisoOperacion, FormularioCorreccion } from "@/components/finanzas/operaciones";
import { PreguntaSaldoAFavor } from "@/components/finanzas/pregunta-saldo";
import { AsientosDocumento, Datos, InsigniaFinanciera, ResumenImportes, Seccion } from "@/components/finanzas/resumen";
import { Desplegable } from "@/components/operaciones";
import { Tabla } from "@/components/finanzas/tabla";
import { DescuentosCargo, MENSAJES_DESCUENTO } from "@/components/descuentos/descuentos";

export default function PaginaCargo({ params, searchParams }: PageProps<"/finanzas/cargos/[id]">) {
  return (
    <Suspense fallback={<Cargando />}>
      <Contenido params={params} searchParams={searchParams} />
    </Suspense>
  );
}

async function Contenido({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: ParametrosBusqueda }) {
  const usuario = await requerirUsuario();
  const { id } = await params;
  const parametros = await searchParams;
  if (!esUuid(id)) notFound();

  const supabase = await createClient();
  const [{ data: cargo }, { data: aplicaciones }, { data: descuentos }] = await Promise.all([
    supabase.from("saldos_cargos").select("*").eq("id", id).maybeSingle(),
    supabase.from("aplicaciones_cobro").select("id, cobro_id, monto, fecha, estado").eq("cargo_id", id).order("created_at"),
    supabase.from("descuentos_cargo").select("id").eq("cargo_id", id),
  ]);
  const descuentosIds = (descuentos ?? []).map((d) => d.id);
  if (!cargo || !cargo.cliente_id) notFound();

  const [{ data: saldoCliente }, { data: periodo }] = await Promise.all([
    supabase.from("saldos_clientes").select("saldo_a_favor").eq("cliente_id", cargo.cliente_id).maybeSingle(),
    cargo.origen_tipo === "periodo_membresia" && cargo.origen_id
      ? supabase.from("periodos_membresia").select("membresia_id").eq("id", cargo.origen_id).maybeSingle()
      : Promise.resolve({ data: null }),
  ]);
  // Documento operativo que originó el cargo (E4 y E5).
  const operacion =
    cargo.origen_tipo === "traslado_ambulancia"
      ? { ruta: `/ambulancias/${cargo.origen_id}`, texto: "Traslado de ambulancia particular" }
      : cargo.origen_tipo === "alquiler"
        ? { ruta: `/alquileres/${cargo.origen_id}`, texto: "Alquiler de vehículo" }
        : cargo.origen_tipo === "transporte"
          ? { ruta: `/transportes/${cargo.origen_id}`, texto: "Transporte con conductor" }
          : null;

  const ruta = `/finanzas/cargos/${id}`;
  const vigente = cargo.estado === "vigente";
  const pendiente = aCentavos(cargo.pendiente) ?? 0;

  return (
    <>
      <Encabezado
        titulo={cargo.concepto}
        descripcion={<InsigniaFinanciera estado={cargo.estado} />}
        volver={{ href: "/finanzas/cargos", etiqueta: "Cargos" }}
      />
      <AvisoOperacion
        parametros={parametros}
        mensajes={{ guardado: "Cargo registrado.", aplicado: "Saldo a favor aplicado.", corregido: "Cargo anulado.", ...MENSAJES_DESCUENTO }}
      />

      <ResumenImportes
        importes={[
          { etiqueta: "Total del cargo", valor: cargo.monto },
          { etiqueta: "Pagado", valor: cargo.aplicado },
          ...((aCentavos(cargo.descontado) ?? 0) > 0 ? [{ etiqueta: "Descuentos", valor: cargo.descontado }] : []),
          { etiqueta: "Pendiente", valor: cargo.pendiente, destacado: true },
          { etiqueta: "Saldo a favor del cliente", valor: saldoCliente?.saldo_a_favor ?? 0 },
        ]}
      />
      <Datos
        filas={[
          ["Cliente", <Link key="c" href={`/finanzas/pendientes/${cargo.cliente_id}`} className="text-enlace hover:underline">{cargo.cliente_nombre}</Link>],
          ["Actividad", cargo.actividad ? ETIQUETAS_ACTIVIDAD[cargo.actividad] : null],
          ["Fecha", formatearFecha(cargo.fecha)],
          ["Vencimiento", formatearFecha(cargo.vencimiento)],
          [
            "Origen",
            periodo ? (
              <Link key="o" href={`/membresias/${periodo.membresia_id}`} className="text-enlace hover:underline">
                Mensualidad de membresía
              </Link>
            ) : operacion ? (
              <Link key="o" href={operacion.ruta} className="text-enlace hover:underline">
                {operacion.texto}
              </Link>
            ) : cargo.origen_tipo === "manual" ? (
              "Cargo administrativo"
            ) : (
              cargo.origen_tipo
            ),
          ],
          ["Registrado", formatearFechaHora(cargo.created_at)],
          ...(cargo.estado === "anulado"
            ? ([["Motivo de anulación", cargo.motivo_anulacion], ["Anulado", formatearFechaHora(cargo.anulado_en)]] as [string, string | null][])
            : []),
        ]}
      />

      <PreguntaSaldoAFavor
        cargoId={id}
        concepto={cargo.concepto ?? "Cargo"}
        vigente={vigente}
        pendiente={cargo.pendiente}
        aFavor={saldoCliente?.saldo_a_favor}
        rol={usuario}
        volver={ruta}
        recienAplicado={parametros.aplicado === "1"}
      />
      {vigente && pendiente > 0 && (
        <p className="mb-6">
          <Link href={rutaNuevoCobro(cargo.cliente_id, { volver: ruta, monto: cargo.pendiente })} className="boton boton-secundario">
            Registrar cobro de este cliente
          </Link>
        </p>
      )}

      <Seccion titulo="Pagos aplicados">
        <Tabla
          filas={aplicaciones ?? []}
          enlace={(a) => `/finanzas/cobros/${a.cobro_id}`}
          vacio="Todavía no se ha aplicado ningún pago a este cargo."
          columnas={[
            { clave: "fecha", etiqueta: "Fecha", celda: (a) => formatearFecha(a.fecha) },
            { clave: "monto", etiqueta: "Importe", numerica: true, celda: (a) => formatearMoneda(a.monto) },
            { clave: "estado", etiqueta: "Estado", celda: (a) => <InsigniaFinanciera estado={a.estado} /> },
          ]}
        />
      </Seccion>

      <DescuentosCargo
        cargoId={id}
        montoCargo={cargo.monto}
        pendiente={cargo.pendiente}
        vigente={vigente}
        usuario={usuario}
        volver={ruta}
        abierta={parametros.descuento === "1" || parametros.descuento_reversado === "1"}
      />

      {vigente && puede("corregir", usuario) && (
        <Seccion titulo="Correcciones">
          <Desplegable titulo="Anular cargo" peligro>
            <p className="mb-4 text-sm">
              Reversa el ingreso reconocido y sus descuentos. Lo ya pagado ({formatearMoneda(cargo.aplicado)}) vuelve al saldo a
              favor del cliente; no se mueve dinero.
            </p>
            <FormularioCorreccion
              tipo="cargo"
              id={id}
              volver={ruta}
              textoEnviar="Anular cargo"
              confirmacion="Confirmo la anulación de este cargo"
            />
          </Desplegable>
        </Seccion>
      )}

      {puede("verTesoreria", usuario) && (
        <Seccion titulo="Asientos contables">
          <AsientosDocumento origenes={[{ tipo: "cargo", id }, ...descuentosIds.map((d) => ({ tipo: "descuento" as const, id: d }))]} />
        </Seccion>
      )}
    </>
  );
}

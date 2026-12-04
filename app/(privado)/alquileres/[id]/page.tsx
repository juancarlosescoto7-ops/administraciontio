import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { puede } from "@/lib/auth/roles";
import { requerirUsuario } from "@/lib/auth/sesion";
import { esUuid } from "@/lib/catalogos/presentacion";
import { cancelarAlquiler, devolverAlquiler, entregarAlquiler, modificarAlquiler } from "@/lib/alquileres/acciones";
import { camposRevisionFallas } from "@/lib/flota/prevenciones";
import { fallasPendientes } from "@/lib/flota/revision";
import { AvisoFallas } from "@/components/flota/fallas-vehiculo";
import {
  accionesAlquiler,
  camposCancelarAlquiler,
  camposDevolucion,
  camposEntrega,
  camposModificar,
  diferenciaCombustible,
  ETIQUETAS_COMBUSTIBLE,
  ETIQUETAS_ESTADO_ALQUILER,
} from "@/lib/alquileres/definiciones";
import { formatearKm } from "@/lib/flota/definiciones";
import { rutaNuevoCobro } from "@/lib/finanzas/enlaces";
import { AvanceServicio } from "@/components/avance-servicio";
import { formatearFechaHora, formatearMoneda } from "@/lib/formato";
import { createClient } from "@/lib/supabase/server";
import type { Json } from "@/lib/supabase/tipos-bd";
import { ResultadoServicio } from "@/components/bonos/resultado-servicio";
import { DescuentoPactado, DescuentosCargo, MENSAJES_DESCUENTO } from "@/components/descuentos/descuentos";
import { precioNeto, textoDescuento } from "@/lib/descuentos/definiciones";
import { Cargando, Encabezado } from "@/components/encabezado";
import { InsigniaFinanciera } from "@/components/ambulancias/insignias";
import type { ParametrosBusqueda } from "@/components/finanzas/filtros";
import { AvisoOperacion, FormularioOperacion } from "@/components/finanzas/operaciones";
import { PreguntaSaldoAFavor } from "@/components/finanzas/pregunta-saldo";
import { Datos, ResumenImportes, Seccion } from "@/components/finanzas/resumen";
import { Tabla } from "@/components/finanzas/tabla";
import { Desplegable, Historial, InsigniaEstado, ListaAvisos } from "@/components/operaciones";

export default function PaginaAlquiler({ params, searchParams }: PageProps<"/alquileres/[id]">) {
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
  const { data: a } = await supabase.from("saldos_alquileres").select("*").eq("id", id).maybeSingle();
  if (!a || !a.estado || !a.cliente_id || !a.entrega_prevista || !a.devolucion_prevista) notFound();

  const [{ data: adicionales }, { data: saldo }, { data: avisos }, { data: historial }, { data: tarifa }, { data: km }, { data: kmEsperado }, fallas] =
    await Promise.all([
    supabase.from("cargos_adicionales_alquiler").select("id, concepto, monto, created_at").eq("alquiler_id", id).order("created_at"),
    supabase.from("saldos_clientes").select("saldo_a_favor").eq("cliente_id", a.cliente_id).maybeSingle(),
    supabase.rpc("avisos_operacion", { p_origen_tipo: "alquiler", p_origen_id: id }),
    supabase.rpc("historial_operacion", { p_entidad: "alquileres", p_registro_id: id }),
    a.tarifa_id ? supabase.from("tarifas").select("nombre").eq("id", a.tarifa_id).maybeSingle() : Promise.resolve({ data: null }),
    supabase.from("alquileres").select("motivo_descuadre_km, descuento_tipo, descuento_valor, descuento_motivo").eq("id", id).maybeSingle(),
    // Lectura esperada al entregar: la última llegada registrada del vehículo.
    a.estado === "reservado" && a.vehiculo_id
      ? supabase.rpc("kilometraje_vehiculo", { p_vehiculo_id: a.vehiculo_id })
      : Promise.resolve({ data: null }),
    // Fallas reportadas del vehículo: se revisan antes de entregarlo.
    fallasPendientes(supabase, a.estado === "reservado" ? a.vehiculo_id : null),
  ]);

  const acciones = accionesAlquiler(a.estado, usuario);
  // Precio que se cobrará: el pactado menos el descuento pactado, si hay.
  const neto = precioNeto(a.precio_pactado, km?.descuento_tipo, km?.descuento_valor);
  const conDescuento = Boolean(km?.descuento_tipo);
  const aFavor = Number(saldo?.saldo_a_favor ?? 0);
  const combustible = diferenciaCombustible(a.combustible_salida, a.combustible_regreso);

  return (
    <>
      <Encabezado
        titulo={`Alquiler · ${a.vehiculo_nombre}`}
        descripcion={
          <span className="flex flex-wrap items-center gap-2">
            <InsigniaEstado estado={a.estado} etiquetas={ETIQUETAS_ESTADO_ALQUILER} finales={["devuelto", "cancelado"]} />
            <InsigniaFinanciera estado={a.estado_financiero} />
          </span>
        }
        volver={{ href: "/alquileres", etiqueta: "Alquileres" }}
        acciones={
          <Link href={`/alquileres/${id}/contrato`} className="boton boton-secundario">
            Contrato
          </Link>
        }
      />
      <AvisoOperacion
        parametros={parametros}
        mensajes={{
          guardado: "Reserva registrada.",
          gastos: "Bonos y gastos registrados.",
          modificado: "Reserva modificada.",
          entregado: "Entrega registrada.",
          devuelto: "Devolución registrada.",
          aplicado: "Saldo a favor aplicado.",
          cancelado: "Reserva cancelada.",
          ...MENSAJES_DESCUENTO,
        }}
      />
      <ListaAvisos avisos={avisos} />
      <AvisoFallas fallas={fallas} vehiculo={a.vehiculo_nombre} conConductor={false} />

      <AvanceServicio
        pasos={(["reservado", "entregado", "devuelto"] as const).map((clave) => ({ clave, etiqueta: ETIQUETAS_ESTADO_ALQUILER[clave] }))}
        estado={a.estado}
        cancelado={a.estado === "cancelado"}
        siguiente={acciones.entregar ? "entregar el vehículo" : acciones.devolver ? "recibir la devolución" : null}
        descripcion={
          acciones.entregar ? (
            <>El vehículo queda ocupado hasta su devolución real. Puede entregarse con saldo pendiente.
              {kmEsperado != null && ` Última llegada registrada: ${formatearKm(kmEsperado)}.`}</>
          ) : acciones.devolver ? (
            <>Salida: {a.km_salida?.toLocaleString("es-HN")} km, combustible {a.combustible_salida ? ETIQUETAS_COMBUSTIBLE[a.combustible_salida] : "—"}. Genera
              un único cargo por {formatearMoneda(a.precio_pactado)} más los cargos adicionales que registre expresamente. No se calculan multas ni daños.
              {conDescuento && ` Se aplicará el descuento pactado de ${textoDescuento(km?.descuento_tipo, km?.descuento_valor)} sobre el precio pactado.`}
              {aFavor > 0 && ` El cliente tiene ${formatearMoneda(aFavor)} a favor.`}</>
          ) : null
        }
        terminado="Alquiler devuelto: no hay pasos pendientes."
      >
        {acciones.entregar ? (
          <FormularioOperacion
            campos={[...camposEntrega(kmEsperado ?? null), ...camposRevisionFallas(fallas.length, false)]}
            accion={entregarAlquiler.bind(null, id, fallas.map((f) => f.id))}
            textoEnviar="Registrar entrega"
            prefijo="entrega-"
            tono="exito"
          />
        ) : acciones.devolver ? (
          <FormularioOperacion
              campos={camposDevolucion(aFavor > 0, puede("corregirKilometraje", usuario))}
              accion={devolverAlquiler.bind(null, id, aFavor > 0)}
              textoEnviar="Registrar devolución"
              tono="exito"
              prefijo="devolucion-"
            />
        ) : null}
      </AvanceServicio>

      <Seccion titulo="Datos del alquiler">
        <Datos
          filas={[
            ["Cliente", <Link key="c" href={`/clientes/${a.cliente_id}`} className="text-enlace hover:underline">{a.cliente_nombre}</Link>],
            [
              "Vehículo",
              <Link key="v" href={`/flota/${a.vehiculo_id}`} className="text-enlace hover:underline">
                {`${a.vehiculo_nombre}${a.vehiculo_placa ? ` · ${a.vehiculo_placa}` : ""}`}
              </Link>,
            ],
            ["Entrega prevista", formatearFechaHora(a.entrega_prevista)],
            ["Devolución prevista", formatearFechaHora(a.devolucion_prevista)],
            ["Tarifa de referencia", tarifa?.nombre ?? "Sin tarifa"],
            ["Precio pactado", formatearMoneda(a.precio_pactado)],
            ["Observaciones", a.notas],
            ["Registrado", formatearFechaHora(a.created_at)],
            ...(a.estado === "cancelado"
              ? ([["Cancelado", formatearFechaHora(a.cancelado_en)], ["Motivo de cancelación", a.motivo_cancelacion]] as [string, string | null][])
              : []),
          ]}
        />
        {acciones.modificar && (
          <Desplegable titulo="Modificar la reserva">
            <p className="mb-4 text-sm texto-tenue">Se vuelve a comprobar en la base que el vehículo esté libre en las nuevas fechas.</p>
            <FormularioOperacion
              campos={camposModificar(id)}
              accion={modificarAlquiler.bind(null, id, a.tarifa_id)}
              textoEnviar="Guardar cambios"
              registro={{
                vehiculo_id: a.vehiculo_id,
                entrega: a.entrega_prevista,
                devolucion: a.devolucion_prevista,
                precio: a.precio_pactado,
                notas: a.notas,
                motivo: null,
              }}
              prefijo="modificar-"
            />
          </Desplegable>
        )}
      </Seccion>

      <Seccion titulo="Entrega">
        {a.entrega_real ? (
          <Datos
            filas={[
              ["Entregado", formatearFechaHora(a.entrega_real)],
              ["Kilometraje de salida", a.km_salida?.toLocaleString("es-HN") ?? null],
              ...(km?.motivo_descuadre_km ? ([["Descuadre de kilometraje", km.motivo_descuadre_km]] as [string, string][]) : []),
              ["Combustible de salida", a.combustible_salida ? ETIQUETAS_COMBUSTIBLE[a.combustible_salida] : null],
              ["Observaciones", a.notas_entrega],
            ]}
          />
        ) : (
          <p className="tarjeta p-4 texto-tenue">Todavía no se ha entregado.</p>
        )}
      </Seccion>

      <Seccion titulo="Devolución">
        {a.devolucion_real ? (
          <>
            <Datos
              filas={[
                ["Devuelto", formatearFechaHora(a.devolucion_real)],
                ["Kilometraje de regreso", a.km_regreso?.toLocaleString("es-HN") ?? null],
                ["Recorrido", a.km_recorridos === null ? null : `${a.km_recorridos.toLocaleString("es-HN")} km`],
                [
                  "Combustible",
                  `${a.combustible_salida ? ETIQUETAS_COMBUSTIBLE[a.combustible_salida] : "—"} → ${a.combustible_regreso ? ETIQUETAS_COMBUSTIBLE[a.combustible_regreso] : "—"}${
                    combustible === null || combustible === 0 ? "" : ` (${combustible > 0 ? "+" : ""}${combustible} cuartos)`
                  }`,
                ],
                ["Observaciones", a.notas_devolucion],
                ...(a.motivo_correccion_km ? ([["Corrección de kilometraje", a.motivo_correccion_km]] as [string, string][]) : []),
              ]}
            />
            <Tabla
              filas={adicionales ?? []}
              vacio="Sin cargos adicionales."
              columnas={[
                { clave: "concepto", etiqueta: "Cargo adicional", celda: (x) => x.concepto },
                { clave: "monto", etiqueta: "Importe", numerica: true, celda: (x) => formatearMoneda(x.monto) },
              ]}
            />
          </>
        ) : (
          <p className="tarjeta p-4 texto-tenue">Todavía no se ha devuelto.</p>
        )}
      </Seccion>

      <Seccion titulo="Cobros">
        <ResumenImportes
          importes={[
            { etiqueta: "Precio pactado", valor: a.precio_pactado },
            { etiqueta: "Cargos adicionales", valor: a.total_adicionales },
            { etiqueta: "Pagado", valor: a.aplicado },
            { etiqueta: "Pendiente", valor: a.pendiente, destacado: true, ayuda: a.cargo_id ? undefined : "El cargo se genera al devolver" },
          ]}
        />
        <p className="mb-4 flex flex-wrap items-center gap-3">
          <span className="text-sm texto-tenue">Saldo a favor del cliente: {formatearMoneda(aFavor)}</span>
          {a.cargo_id && (
            <Link href={`/finanzas/cargos/${a.cargo_id}`} className="text-sm text-enlace underline">
              Ver cargo
            </Link>
          )}
          {puede("registrarCobro", usuario) && a.estado !== "cancelado" && (
            <Link href={rutaNuevoCobro(a.cliente_id, { volver: `/alquileres/${id}`, monto: Number(a.pendiente ?? 0) > 0 ? a.pendiente : null })} className="boton boton-secundario">
              {a.cargo_id ? "Registrar cobro" : "Registrar anticipo"}
            </Link>
          )}
        </p>
        {a.cargo_id && (
          <PreguntaSaldoAFavor
            cargoId={a.cargo_id}
            concepto="Alquiler de vehículo"
            vigente={a.cargo_estado === "vigente"}
            pendiente={a.pendiente}
            aFavor={aFavor}
            rol={usuario}
            volver={`/alquileres/${id}`}
            recienAplicado={parametros.aplicado === "1"}
          />
        )}
        {a.estado === "cancelado" && aFavor > 0 && (
          <p className="text-sm texto-tenue">El dinero recibido sigue como saldo a favor del cliente hasta que se aplique o se devuelva.</p>
        )}
      </Seccion>

      {a.cargo_id ? (
        <DescuentosCargo
          cargoId={a.cargo_id}
          montoCargo={a.importe_total}
          pendiente={a.pendiente}
          vigente={a.cargo_estado === "vigente"}
          usuario={usuario}
          volver={`/alquileres/${id}`}
          abierta={parametros.descuento === "1" || parametros.descuento_reversado === "1"}
        />
      ) : (
        a.estado !== "cancelado" &&
        km && (
          <DescuentoPactado
            servicio="alquiler"
            id={id}
            actual={km}
            precio={a.precio_pactado}
            usuario={usuario}
            volver={`/alquileres/${id}`}
          />
        )
      )}

      <ResultadoServicio
        tipo="alquiler"
        id={id}
        rol={usuario}
        estimado={a.estado === "cancelado" ? null : { monto: neto, nota: `Precio pactado${conDescuento ? " menos el descuento pactado" : ""}: se convierte en cargo al devolver el vehículo.` }}
        abierta={parametros.gastos === "1"}
        recomendacion={parametros.devuelto === "1" ? { titulo: "Vehículo devuelto: resultado del alquiler", parametro: "devuelto" } : null}
      />

      {acciones.cancelar && (
        <Seccion titulo="Cancelación de la reserva">
          <Desplegable titulo="Cancelar la reserva" peligro>
            <p className="mb-4 text-sm texto-tenue">Libera el vehículo. No genera cargo; los anticipos quedan como saldo a favor.</p>
            <FormularioOperacion campos={camposCancelarAlquiler()} accion={cancelarAlquiler.bind(null, id)} textoEnviar="Cancelar reserva" prefijo="cancelar-" tono="peligro" />
          </Desplegable>
        </Seccion>
      )}

      <Seccion titulo="Historial">
        <Historial eventos={historial} acciones={ACCIONES} describir={describir} />
      </Seccion>
    </>
  );
}

const ACCIONES: Record<string, string> = {
  registrar_alquiler: "Reserva registrada",
  modificar_alquiler: "Reserva modificada",
  revisar_prevenciones: "Fallas reportadas revisadas",
  entregar_alquiler: "Entregado",
  devolver_alquiler: "Devuelto",
  cancelar_alquiler: "Cancelado",
};

function describir(accion: string, despues: Json): string | null {
  const d = (despues ?? {}) as Record<string, Json>;
  switch (accion) {
    case "entregar_alquiler":
      return `Kilometraje ${d.km_salida}, combustible ${ETIQUETAS_COMBUSTIBLE[d.combustible_salida as keyof typeof ETIQUETAS_COMBUSTIBLE] ?? "—"}.`;
    case "devolver_alquiler":
      return `Kilometraje ${d.km_regreso}; cargo de ${formatearMoneda(String(d.importe))}${Number(d.cargos_adicionales) > 0 ? ` (incluye ${formatearMoneda(String(d.cargos_adicionales))} adicionales)` : ""}.`;
    case "modificar_alquiler":
      return `Nuevo período: ${formatearFechaHora(String(d.entrega_prevista))} – ${formatearFechaHora(String(d.devolucion_prevista))}, ${formatearMoneda(String(d.precio_pactado))}.`;
    default:
      return null;
  }
}

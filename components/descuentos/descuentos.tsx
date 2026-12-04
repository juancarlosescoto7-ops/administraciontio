import { puede } from "@/lib/auth/roles";
import type { UsuarioActual } from "@/lib/auth/sesion";
import { estadoInicial } from "@/lib/catalogos/estado";
import { valoresDesdeRegistro } from "@/lib/catalogos/validacion";
import { otorgarDescuento, pactarDescuento, quitarDescuentoPactado, reversarDescuento } from "@/lib/descuentos/acciones";
import {
  camposDescuento,
  ETIQUETAS_ORIGEN_DESCUENTO,
  textoDescuento,
  type ServicioDescuento,
} from "@/lib/descuentos/definiciones";
import { camposCorreccion } from "@/lib/finanzas/definiciones";
import { aCentavos } from "@/lib/finanzas/montos";
import { formatearFecha, formatearMoneda, hoyEnTegucigalpa } from "@/lib/formato";
import { createClient } from "@/lib/supabase/server";
import { FormularioCatalogo } from "@/components/catalogos/formulario-catalogo";
import { FormularioOperacion } from "@/components/finanzas/operaciones";
import { InsigniaFinanciera, Seccion } from "@/components/finanzas/resumen";
import { Tabla } from "@/components/finanzas/tabla";
import { Desplegable } from "@/components/operaciones";

/** Mensajes de AvisoOperacion tras otorgar, fijar o reversar un descuento. */
export const MENSAJES_DESCUENTO = {
  descuento: "Descuento registrado.",
  descuento_reversado: "Descuento reversado: el importe vuelve a quedar pendiente.",
} as const;

/**
 * Descuentos de un cargo: lista, «Otorgar descuento» sobre lo pendiente y
 * reverso de cada uno. Asiento: Debe Descuentos concedidos / Haber Cuentas
 * por cobrar (no mueve dinero).
 */
export async function DescuentosCargo({
  cargoId,
  montoCargo,
  pendiente,
  vigente,
  usuario,
  volver,
  abierta = false,
}: {
  cargoId: string;
  montoCargo: number | string | null;
  pendiente: number | string | null;
  vigente: boolean;
  usuario: UsuarioActual;
  volver: string;
  abierta?: boolean;
}) {
  const supabase = await createClient();
  const { data: descuentos } = await supabase
    .from("descuentos_cargo")
    .select("id, origen, tipo, porcentaje, monto, fecha, motivo, estado, motivo_reverso")
    .eq("cargo_id", cargoId)
    .order("created_at");
  const lista = descuentos ?? [];
  const autorizado = puede("otorgarDescuentos", usuario);
  const hayPendiente = (aCentavos(pendiente) ?? 0) > 0;
  const vigentes = lista.filter((d) => d.estado === "vigente");
  const total = vigentes.reduce((suma, d) => suma + (aCentavos(d.monto) ?? 0), 0);

  if (lista.length === 0 && !(autorizado && vigente && hayPendiente)) return null;

  return (
    <Seccion
      titulo="Descuentos"
      abierta={abierta}
      resumen={total > 0 ? `${formatearMoneda(total / 100)} descontados` : "Sin descuentos"}
    >
      {lista.length > 0 && (
        <Tabla
          filas={lista}
          vacio="Sin descuentos."
          columnas={[
            { clave: "fecha", etiqueta: "Fecha", celda: (d) => formatearFecha(d.fecha) },
            { clave: "origen", etiqueta: "Origen", celda: (d) => ETIQUETAS_ORIGEN_DESCUENTO[d.origen] ?? d.origen },
            {
              clave: "tipo",
              etiqueta: "Descuento",
              celda: (d) => (d.tipo === "porcentaje" ? textoDescuento("porcentaje", d.porcentaje) : "En lempiras"),
            },
            { clave: "monto", etiqueta: "Importe", numerica: true, celda: (d) => formatearMoneda(d.monto) },
            { clave: "motivo", etiqueta: "Motivo", celda: (d) => (d.estado === "vigente" ? d.motivo : `${d.motivo} · Reverso: ${d.motivo_reverso}`) },
            { clave: "estado", etiqueta: "Estado", celda: (d) => <InsigniaFinanciera estado={d.estado} /> },
          ]}
        />
      )}

      {autorizado && vigente && hayPendiente && (
        <Desplegable titulo="Otorgar descuento" abierto={lista.length === 0 && abierta}>
          <p className="mb-4 text-sm">
            Se descuenta de lo que el cliente aún debe ({formatearMoneda(pendiente)}); lo ya pagado no se descuenta. El
            porcentaje se calcula sobre el total del cargo ({formatearMoneda(montoCargo)}).
          </p>
          <FormularioOperacion
            campos={camposDescuento({ requerido: true })}
            accion={otorgarDescuento.bind(null, cargoId, volver)}
            textoEnviar="Otorgar descuento"
            prefijo="descuento-"
          />
        </Desplegable>
      )}

      {autorizado &&
        vigente &&
        vigentes.map((d) => {
          const campos = camposCorreccion("Confirmo el reverso de este descuento");
          return (
            <Desplegable key={d.id} titulo={`Reversar descuento de ${formatearMoneda(d.monto)}`} peligro>
              <p className="mb-4 text-sm">El importe vuelve a quedar pendiente de pago. No se mueve dinero.</p>
              <FormularioCatalogo
                campos={campos}
                accion={reversarDescuento.bind(null, d.id, volver)}
                estadoInicial={estadoInicial(valoresDesdeRegistro({ campos }, null))}
                textoEnviar="Reversar descuento"
                rutaCancelar={null}
                hoy={hoyEnTegucigalpa()}
                prefijo={`reverso-${d.id.slice(0, 8)}-`}
                tono="peligro"
              />
            </Desplegable>
          );
        })}
    </Seccion>
  );
}

export type DescuentoPactadoActual = {
  descuento_tipo: string | null;
  descuento_valor: number | string | null;
  descuento_motivo: string | null;
};

/**
 * Descuento pactado de un servicio que todavía no tiene cargo (o de una
 * membresía, para sus cuotas). Se aplica solo cuando nace el cargo.
 */
export function DescuentoPactado({
  servicio,
  id,
  actual,
  precio,
  usuario,
  volver,
}: {
  servicio: ServicioDescuento;
  id: string;
  actual: DescuentoPactadoActual;
  /** Precio pactado (o de la cuota), para mostrar el importe estimado. */
  precio: number | string | null;
  usuario: UsuarioActual;
  volver: string;
}) {
  const autorizado = puede("otorgarDescuentos", usuario);
  const tiene = Boolean(actual.descuento_tipo);
  if (!tiene && !autorizado) return null;
  const membresia = servicio === "membresia";
  const camposPactar = [
    ...camposDescuento({
      requerido: true,
      ayudaValor: membresia ? "Por cuota: en lempiras o en porcentaje del precio de cada cuota." : "En lempiras o en porcentaje del precio pactado.",
    }),
    ...(membresia
      ? [{
          nombre: "incluir_emitidas",
          etiqueta: "Aplicar también a las cuotas ya emitidas sin pagos",
          tipo: "booleano" as const,
          ayuda: "Si no, solo a las cuotas que se emitan desde ahora.",
        }]
      : []),
  ];
  const estimado =
    tiene && actual.descuento_tipo === "porcentaje" && precio !== null
      ? Math.round(((aCentavos(precio) ?? 0) * (aCentavos(actual.descuento_valor) ?? 0)) / 10_000) / 100
      : null;

  return (
    <Seccion
      titulo={membresia ? "Descuento por cuota" : "Descuento pactado"}
      resumen={tiene ? textoDescuento(actual.descuento_tipo, actual.descuento_valor) : "Sin descuento"}
    >
      {tiene ? (
        <p className="mb-3 text-sm">
          <strong>{textoDescuento(actual.descuento_tipo, actual.descuento_valor)}</strong>
          {estimado !== null && ` (unos ${formatearMoneda(estimado)} sobre ${formatearMoneda(precio)})`}
          {" · "}
          {actual.descuento_motivo}.{" "}
          <span className="texto-tenue">
            {membresia
              ? "Se aplica a cada cuota que se emite; las cuotas ya emitidas conservan lo que tenían."
              : "Se aplicará al generarse el cargo del servicio; hasta entonces puede cambiarse."}
          </span>
        </p>
      ) : (
        <p className="mb-3 text-sm texto-tenue">
          {membresia
            ? "Sin descuento por cuota. Para una sola cuota, ábrala y otorgue el descuento sobre su cargo."
            : "Sin descuento. Se aplica al generarse el cargo; después, puede otorgarse sobre el cargo."}
        </p>
      )}
      {autorizado && (
        <>
          <Desplegable titulo={tiene ? "Cambiar descuento" : "Pactar descuento"}>
            <FormularioOperacion
              campos={camposPactar}
              accion={pactarDescuento.bind(null, servicio, id, volver)}
              textoEnviar="Guardar descuento"
              registro={tiene ? { ...actual, incluir_emitidas: false } : null}
              prefijo="pactado-"
            />
          </Desplegable>
          {tiene && (
            <Desplegable titulo="Quitar descuento" peligro>
              <FormularioOperacion
                campos={[{ nombre: "motivo", etiqueta: "Motivo", tipo: "texto", max: 300, ayuda: "Opcional." }]}
                accion={quitarDescuentoPactado.bind(null, servicio, id, volver)}
                textoEnviar="Quitar descuento"
                prefijo="quitar-descuento-"
                tono="peligro"
              />
            </Desplegable>
          )}
        </>
      )}
    </Seccion>
  );
}

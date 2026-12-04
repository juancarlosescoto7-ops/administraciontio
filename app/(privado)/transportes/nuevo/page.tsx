import Link from "next/link";
import { Suspense } from "react";
import { puede } from "@/lib/auth/roles";
import { requerirUsuario } from "@/lib/auth/sesion";
import { esUuid, primerValor } from "@/lib/catalogos/presentacion";
import { limpiarBusqueda } from "@/lib/catalogos/validacion";
import { registrarTransporte } from "@/lib/transportes/acciones";
import { camposSolicitudTransporte } from "@/lib/transportes/definiciones";
import { camposDescuentoAlta } from "@/lib/descuentos/definiciones";
import { tarifasServicio } from "@/lib/servicios/campos";
import { aFechaHoraLocal, formatearMoneda } from "@/lib/formato";
import { LineasGasto } from "@/components/bonos/lineas-gasto";
import { opcionesLineas } from "@/lib/bonos/servidor";
import { createClient } from "@/lib/supabase/server";
import { Cargando, Encabezado, SinPermiso } from "@/components/encabezado";
import { BuscarCliente, type ParametrosBusqueda } from "@/components/finanzas/filtros";
import { FormularioOperacion } from "@/components/finanzas/operaciones";

export default function PaginaNuevoTransporte({ searchParams }: PageProps<"/transportes/nuevo">) {
  return (
    <>
      <Encabezado titulo="Nueva solicitud de transporte" volver={{ href: "/transportes", etiqueta: "Transportes" }} />
      <Suspense fallback={<Cargando />}>
        <Contenido searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Contenido({ searchParams }: { searchParams: ParametrosBusqueda }) {
  const usuario = await requerirUsuario();
  if (!puede("gestionarTransportes", usuario)) {
    return <SinPermiso mensaje="Su rol permite consultar transportes, no registrarlos." />;
  }
  const parametros = await searchParams;
  const clienteId = primerValor(parametros.cliente);
  if (!esUuid(clienteId)) {
    return (
      <>
        <p className="mb-4 texto-tenue">Busque y elija el cliente.</p>
        <BuscarCliente ruta="/transportes/nuevo" busqueda={limpiarBusqueda(primerValor(parametros.q))} />
      </>
    );
  }

  const supabase = await createClient();
  const [{ data: cliente }, { data: tarifas }, { data: saldo }, opcionesGasto] = await Promise.all([
    supabase.from("clientes").select("id, nombre").eq("id", clienteId).eq("activo", true).maybeSingle(),
    supabase.from("tarifas").select("id, nombre, precio_base").eq("actividad", "transportes").eq("activo", true).order("nombre"),
    supabase.from("saldos_clientes").select("saldo_a_favor").eq("cliente_id", clienteId).maybeSingle(),
    opcionesLineas(supabase),
  ]);
  if (!cliente) return <BuscarCliente ruta="/transportes/nuevo" busqueda="" />;
  const aFavor = Number(saldo?.saldo_a_favor ?? 0);

  return (
    <>
      <p className="mb-4">
        Cliente: <span className="font-medium">{cliente.nombre}</span> ·{" "}
        <Link href="/transportes/nuevo" className="text-sm texto-tenue hover:underline">
          cambiar
        </Link>
      </p>
      <div className="tarjeta p-4 sm:p-6">
        <p className="mb-4 text-sm texto-tenue">
          Al indicar la fecha, la hora y la duración se muestra qué vehículos y conductores están libres. El precio pactado queda guardado
          en el servicio; el cargo se genera al completarlo.
          {aFavor > 0 && ` El cliente tiene ${formatearMoneda(aFavor)} a favor, aplicable al finalizar.`}{" "}
          <Link href={`/finanzas/cobros/nuevo?cliente=${cliente.id}`} className="text-enlace underline">
            Registrar anticipo
          </Link>
        </p>
        <FormularioOperacion
          campos={[
            ...camposSolicitudTransporte({ ahora: aFechaHoraLocal(new Date()), tarifas: tarifasServicio(tarifas ?? []) }),
            ...(puede("otorgarDescuentos", usuario) ? camposDescuentoAlta() : []),
          ]}
          accion={registrarTransporte.bind(null, cliente.id)}
          textoEnviar="Registrar solicitud"
          rutaCancelar="/transportes"
          extra={<LineasGasto opciones={opcionesGasto} ingreso={{ etiqueta: "Precio del viaje", campo: "precio", nota: "Estimado: el ingreso se registra al completar el viaje." }} />}
        />
      </div>
    </>
  );
}

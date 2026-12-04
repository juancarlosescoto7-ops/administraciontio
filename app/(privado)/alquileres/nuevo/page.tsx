import Link from "next/link";
import { Suspense } from "react";
import { puede } from "@/lib/auth/roles";
import { requerirUsuario } from "@/lib/auth/sesion";
import { esUuid, primerValor } from "@/lib/catalogos/presentacion";
import { limpiarBusqueda } from "@/lib/catalogos/validacion";
import { registrarAlquiler } from "@/lib/alquileres/acciones";
import { camposReserva, tarifasAlquiler } from "@/lib/alquileres/definiciones";
import { camposDescuentoAlta } from "@/lib/descuentos/definiciones";
import { aFechaHoraLocal, formatearMoneda } from "@/lib/formato";
import { LineasGasto } from "@/components/bonos/lineas-gasto";
import { opcionesLineas } from "@/lib/bonos/servidor";
import { createClient } from "@/lib/supabase/server";
import { Cargando, Encabezado, SinPermiso } from "@/components/encabezado";
import { BuscarCliente, type ParametrosBusqueda } from "@/components/finanzas/filtros";
import { FormularioOperacion } from "@/components/finanzas/operaciones";

export default function PaginaNuevoAlquiler({ searchParams }: PageProps<"/alquileres/nuevo">) {
  return (
    <>
      <Encabezado titulo="Nueva reserva de alquiler" volver={{ href: "/alquileres", etiqueta: "Alquileres" }} />
      <Suspense fallback={<Cargando />}>
        <Contenido searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Contenido({ searchParams }: { searchParams: ParametrosBusqueda }) {
  const usuario = await requerirUsuario();
  if (!puede("gestionarAlquileres", usuario)) {
    return <SinPermiso mensaje="Su rol permite consultar alquileres, no reservarlos." />;
  }
  const parametros = await searchParams;
  const clienteId = primerValor(parametros.cliente);
  if (!esUuid(clienteId)) {
    return (
      <>
        <p className="mb-4 texto-tenue">Busque y elija el cliente.</p>
        <BuscarCliente ruta="/alquileres/nuevo" busqueda={limpiarBusqueda(primerValor(parametros.q))} />
      </>
    );
  }

  const supabase = await createClient();
  const [{ data: cliente }, { data: tarifas }, { data: saldo }, opcionesGasto] = await Promise.all([
    supabase.from("clientes").select("id, nombre").eq("id", clienteId).eq("activo", true).maybeSingle(),
    supabase.from("tarifas").select("id, nombre, precio_base, unidad").eq("actividad", "alquileres").eq("activo", true).order("nombre"),
    supabase.from("saldos_clientes").select("saldo_a_favor").eq("cliente_id", clienteId).maybeSingle(),
    opcionesLineas(supabase),
  ]);
  if (!cliente) return <BuscarCliente ruta="/alquileres/nuevo" busqueda="" />;
  const aFavor = Number(saldo?.saldo_a_favor ?? 0);

  return (
    <>
      <p className="mb-4">
        Cliente: <span className="font-medium">{cliente.nombre}</span> ·{" "}
        <Link href="/alquileres/nuevo" className="text-sm texto-tenue hover:underline">
          cambiar
        </Link>
      </p>
      <div className="tarjeta p-4 sm:p-6">
        <p className="mb-4 text-sm texto-tenue">
          Indique las fechas y elija un vehículo libre: la disponibilidad se actualiza sola. La base vuelve a comprobarla al guardar.
          {aFavor > 0 && ` El cliente tiene ${formatearMoneda(aFavor)} a favor, aplicable al devolver.`}{" "}
          <Link href={`/finanzas/cobros/nuevo?cliente=${cliente.id}`} className="text-enlace underline">
            Registrar anticipo
          </Link>
        </p>
        <FormularioOperacion
          campos={[
            ...camposReserva({ ahora: aFechaHoraLocal(new Date()), tarifas: tarifasAlquiler(tarifas ?? []) }),
            ...(puede("otorgarDescuentos", usuario) ? camposDescuentoAlta() : []),
          ]}
          accion={registrarAlquiler.bind(null, cliente.id)}
          textoEnviar="Confirmar reserva"
          tono="exito"
          rutaCancelar="/alquileres"
          extra={<LineasGasto opciones={opcionesGasto} ingreso={{ etiqueta: "Precio de la reserva", campo: "precio", nota: "Estimado: el ingreso se registra al devolver el vehículo." }} />}
        />
      </div>
    </>
  );
}

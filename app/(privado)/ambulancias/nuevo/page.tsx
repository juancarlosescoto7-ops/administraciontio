import Link from "next/link";
import { Suspense } from "react";
import { puede } from "@/lib/auth/roles";
import { requerirUsuario } from "@/lib/auth/sesion";
import { esUuid, primerValor } from "@/lib/catalogos/presentacion";
import { limpiarBusqueda } from "@/lib/catalogos/validacion";
import { registrarTraslado } from "@/lib/ambulancias/acciones";
import { camposSolicitud } from "@/lib/ambulancias/definiciones";
import { camposDescuentoAlta } from "@/lib/descuentos/definiciones";
import { ETIQUETAS_MODALIDAD } from "@/lib/membresias/definiciones";
import { aFechaHoraLocal, formatearFecha, formatearMoneda, hoyEnTegucigalpa } from "@/lib/formato";
import { tarifasServicio } from "@/lib/servicios/campos";
import { LineasGasto } from "@/components/bonos/lineas-gasto";
import { opcionesLineas } from "@/lib/bonos/servidor";
import { createClient } from "@/lib/supabase/server";
import { Cargando, Encabezado, SinPermiso } from "@/components/encabezado";
import { BuscarCliente, type ParametrosBusqueda } from "@/components/finanzas/filtros";
import { FormularioOperacion } from "@/components/finanzas/operaciones";
import { Seccion } from "@/components/finanzas/resumen";
import { Tabla } from "@/components/finanzas/tabla";
import { InsigniaMembresia } from "@/components/membresias/insignia";

type ClienteSupabase = Awaited<ReturnType<typeof createClient>>;

export default function PaginaNuevoTraslado({ searchParams }: PageProps<"/ambulancias/nuevo">) {
  return (
    <>
      <Encabezado titulo="Nueva solicitud de traslado" volver={{ href: "/ambulancias", etiqueta: "Traslados" }} />
      <Suspense fallback={<Cargando />}>
        <Contenido searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Contenido({ searchParams }: { searchParams: ParametrosBusqueda }) {
  const usuario = await requerirUsuario();
  if (!puede("gestionarTraslados", usuario)) {
    return <SinPermiso mensaje="Su rol permite consultar traslados, no registrarlos." />;
  }
  const parametros = await searchParams;
  const clienteId = primerValor(parametros.cliente);
  if (!esUuid(clienteId)) {
    return (
      <>
        <p className="mb-4 texto-tenue">1. Busque y elija el cliente (titular de la membresía o quien contrata el servicio).</p>
        <BuscarCliente ruta="/ambulancias/nuevo" busqueda={limpiarBusqueda(primerValor(parametros.q))} />
      </>
    );
  }

  const supabase = await createClient();
  const [{ data: cliente }, { data: membresias }] = await Promise.all([
    supabase.from("clientes").select("id, nombre").eq("id", clienteId).eq("activo", true).maybeSingle(),
    supabase
      .from("saldos_membresias")
      .select("id, plan_nombre, estado, modalidad_cupo, cupo_pactado, suspendida_desde")
      .eq("cliente_id", clienteId)
      .neq("estado", "cancelada")
      .order("created_at"),
  ]);
  if (!cliente) return <BuscarCliente ruta="/ambulancias/nuevo" busqueda="" />;

  const base = `/ambulancias/nuevo?cliente=${cliente.id}`;
  const membresiaId = primerValor(parametros.membresia);
  const particular = primerValor(parametros.tipo) === "particular";
  const membresia = (membresias ?? []).find((m) => m.id === membresiaId) ?? null;

  return (
    <>
      <p className="mb-4">
        Cliente: <span className="font-medium">{cliente.nombre}</span> ·{" "}
        <Link href="/ambulancias/nuevo" className="text-sm texto-tenue hover:underline">
          cambiar
        </Link>
      </p>
      <Seccion titulo="2. Tipo de servicio" fija>
        <ul className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          {(membresias ?? []).map((m) => (
            <li key={m.id}>
              <Link
                href={`${base}&membresia=${m.id}`}
                className={`boton ${m.id === membresiaId ? "boton-primario" : "boton-secundario"} flex-col items-start`}
              >
                <span>Cubierto: {m.plan_nombre}</span>
                <InsigniaMembresia estado={m.estado} />
              </Link>
            </li>
          ))}
          <li>
            <Link href={`${base}&tipo=particular`} className={`boton ${particular ? "boton-primario" : "boton-secundario"}`}>
              Servicio particular
            </Link>
          </li>
        </ul>
        {(membresias ?? []).length === 0 && <p className="mt-2 text-sm texto-tenue">El cliente no tiene membresías vigentes.</p>}
      </Seccion>

      {membresia && <Cubierto supabase={supabase} clienteId={cliente.id} membresia={membresia} />}
      {particular && !membresia && (
        <Particular
          supabase={supabase}
          clienteId={cliente.id}
          base={base}
          descuentos={puede("otorgarDescuentos", usuario)}
        />
      )}
    </>
  );
}

async function Cubierto({
  supabase,
  clienteId,
  membresia,
}: {
  supabase: ClienteSupabase;
  clienteId: string;
  membresia: { id: string | null; plan_nombre: string | null; estado: "activa" | "suspendida" | "cancelada" | null; modalidad_cupo: "compartido" | "individual" | null; cupo_pactado: number | null };
}) {
  const membresiaId = membresia.id!;
  const hoy = hoyEnTegucigalpa();
  const opcionesGasto = await opcionesLineas(supabase);
  const { data: vinculos } = await supabase
    .from("membresia_beneficiarios")
    .select("id, beneficiario_id, beneficiarios(nombre)")
    .eq("membresia_id", membresiaId)
    .eq("activo", true);
  const disponibilidad = await Promise.all(
    (vinculos ?? []).map(async (v) => {
      const { data } = await supabase.rpc("consultar_cobertura", { p_membresia_id: membresiaId, p_beneficiario_id: v.beneficiario_id, p_fecha: hoy });
      return { id: v.id, nombre: v.beneficiarios?.nombre ?? "—", cobertura: data?.[0] ?? null };
    }),
  );
  const beneficiarios = (vinculos ?? []).map((v) => ({ valor: v.beneficiario_id, etiqueta: v.beneficiarios?.nombre ?? "—" }));

  return (
    <>
      <Seccion titulo={`3. Cobertura hoy (${formatearFecha(hoy)})`} fija>
        <p className="mb-3 text-sm texto-tenue">
          {membresia.modalidad_cupo ? ETIQUETAS_MODALIDAD[membresia.modalidad_cupo] : ""} · {membresia.cupo_pactado} traslados por período. La
          cobertura y el cupo se validan para la fecha programada al registrar; la solicitud se guarda aunque no haya cobertura.
        </p>
        <Tabla
          filas={disponibilidad}
          vacio="La membresía no tiene beneficiarios activos."
          columnas={[
            { clave: "nombre", etiqueta: "Beneficiario", celda: (d) => d.nombre },
            {
              clave: "cubierto",
              etiqueta: "Hoy",
              celda: (d) =>
                d.cobertura?.cubierto ? <span className="insignia insignia-activo">Cubierto</span> : <span className="insignia insignia-advertencia">No cubierto</span>,
            },
            { clave: "disponibles", etiqueta: "Disponibles", numerica: true, celda: (d) => (d.cobertura?.periodo_id ? `${d.cobertura.disponibles} de ${d.cobertura.cupo}` : "—") },
            { clave: "detalle", etiqueta: "Detalle", celda: (d) => d.cobertura?.motivo ?? d.cobertura?.aviso ?? "—" },
          ]}
        />
      </Seccion>
      <div className="tarjeta p-4 sm:p-6">
        <FormularioOperacion
          campos={camposSolicitud({ tipo: "cubierto", beneficiarios, ahora: aFechaHoraLocal(new Date()) })}
          accion={registrarTraslado.bind(null, clienteId, membresiaId)}
          textoEnviar="Registrar solicitud"
          rutaCancelar="/ambulancias"
          extra={<LineasGasto opciones={opcionesGasto} ingreso={{ etiqueta: "Ingreso directo del traslado", monto: 0, nota: "Cubierto por la membresía: su ingreso está en las cuotas mensuales." }} />}
        />
      </div>
    </>
  );
}

async function Particular({
  supabase,
  clienteId,
  base,
  descuentos,
}: {
  supabase: ClienteSupabase;
  clienteId: string;
  base: string;
  /** El usuario puede pactar un descuento. */
  descuentos: boolean;
}) {
  const opcionesGasto = await opcionesLineas(supabase);
  const [{ data: tarifas }, { data: beneficiarios }, { data: saldo }] = await Promise.all([
    supabase.from("tarifas").select("id, nombre, precio_base, unidad").eq("actividad", "ambulancias").eq("activo", true).order("nombre"),
    supabase.from("beneficiarios").select("id, nombre").eq("activo", true).order("nombre").limit(300),
    supabase.from("saldos_clientes").select("saldo_a_favor").eq("cliente_id", clienteId).maybeSingle(),
  ]);

  return (
    <>
      <div className="tarjeta p-4 sm:p-6">
        <p className="mb-4 text-sm texto-tenue">
          Elija una tarifa para proponer el precio (puede ajustarse) y, al indicar la fecha y la duración, vea qué ambulancias y conductores
          están libres. El cargo se genera al completar el traslado.
          {Number(saldo?.saldo_a_favor ?? 0) > 0 && ` El cliente tiene ${formatearMoneda(saldo?.saldo_a_favor)} a favor, aplicable al finalizar.`}{" "}
          <Link href={`/finanzas/cobros/nuevo?cliente=${clienteId}`} className="text-enlace underline">
            Registrar anticipo
          </Link>
          {" · "}
          <Link href={base} className="underline">
            cambiar tipo
          </Link>
        </p>
        <FormularioOperacion
          campos={[
            ...camposSolicitud({
              tipo: "particular",
              beneficiarios: (beneficiarios ?? []).map((b) => ({ valor: b.id, etiqueta: b.nombre })),
              ahora: aFechaHoraLocal(new Date()),
              tarifas: tarifasServicio(tarifas ?? []),
            }),
            ...(descuentos ? camposDescuentoAlta() : []),
          ]}
          accion={registrarTraslado.bind(null, clienteId, null)}
          textoEnviar="Registrar solicitud"
          rutaCancelar="/ambulancias"
          extra={<LineasGasto opciones={opcionesGasto} ingreso={{ etiqueta: "Precio del traslado", campo: "precio", nota: "Estimado: el ingreso se registra al finalizar el traslado." }} />}
        />
      </div>
    </>
  );
}

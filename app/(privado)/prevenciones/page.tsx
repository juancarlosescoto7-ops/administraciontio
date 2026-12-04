import { Suspense } from "react";
import { puede } from "@/lib/auth/roles";
import { requerirUsuario } from "@/lib/auth/sesion";
import type { Opcion } from "@/lib/catalogos/definiciones";
import { esUuid, primerValor } from "@/lib/catalogos/presentacion";
import { filtroBusqueda } from "@/lib/catalogos/validacion";
import { registrarPrevencion } from "@/lib/flota/acciones";
import { camposPrevencionConVehiculo, FILTROS_PREVENCIONES } from "@/lib/flota/prevenciones";
import { formatearFechaHora, momentoDesdeLocal } from "@/lib/formato";
import { createClient } from "@/lib/supabase/server";
import { Cargando, Encabezado } from "@/components/encabezado";
import { FormularioFiltros, leerFiltros, type ParametrosBusqueda } from "@/components/finanzas/filtros";
import { FormularioOperacion } from "@/components/finanzas/operaciones";
import { Tabla } from "@/components/finanzas/tabla";
import { InsigniaPrevencion } from "@/components/flota/insignias";
import { Desplegable } from "@/components/operaciones";

const LIMITE = 300;

export default function PaginaPrevenciones({ searchParams }: PageProps<"/prevenciones">) {
  return (
    <>
      <Encabezado
        titulo="Prevenciones"
        descripcion="Fallas vistas o escuchadas en los vehículos. Se muestran al reservar o asignar el vehículo, y antes de cada salida hay que confirmar que se revisaron."
      />
      <Suspense fallback={<Cargando />}>
        <Listado searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Listado({ searchParams }: { searchParams: ParametrosBusqueda }) {
  const usuario = await requerirUsuario();
  const parametros = await searchParams;
  const filtros = leerFiltros(parametros, FILTROS_PREVENCIONES);
  const supabase = await createClient();

  const { data: vehiculos } = await supabase.from("vehiculos").select("id, nombre, activo").order("nombre");
  const opcionesVehiculo: Opcion[] = (vehiculos ?? []).map((v) => ({ valor: v.id, etiqueta: `${v.nombre}${v.activo ? "" : " (inactivo)"}` }));
  const filtroVehiculo: Opcion[] = [{ valor: "todos", etiqueta: "Todos" }, ...opcionesVehiculo];
  const vehiculoParametro = primerValor(parametros.vehiculo);
  const vehiculo = esUuid(vehiculoParametro) && opcionesVehiculo.some((o) => o.valor === vehiculoParametro) ? vehiculoParametro : "todos";

  let consulta = supabase
    .from("prevenciones_vehiculo")
    .select("id, vehiculo_id, descripcion, estado, created_at, cerrada_en, nota_cierre, vehiculos(nombre), revisiones_prevencion(count)")
    .order("created_at", { ascending: false })
    .limit(LIMITE + 1);
  if (filtros.estado !== "todas") consulta = consulta.eq("estado", filtros.estado);
  if (vehiculo !== "todos") consulta = consulta.eq("vehiculo_id", vehiculo);
  if (filtros.busqueda) consulta = consulta.or(filtroBusqueda(["descripcion", "nota_cierre"], filtros.busqueda));
  if (filtros.desde) consulta = consulta.gte("created_at", momentoDesdeLocal(`${filtros.desde}T00:00`));
  if (filtros.hasta) consulta = consulta.lte("created_at", momentoDesdeLocal(`${filtros.hasta}T23:59`));
  const { data, error } = await consulta;

  const filas = (data ?? []).slice(0, LIMITE);
  const pendientes = filtros.estado === "pendiente" ? filas.length : null;
  const activos = (vehiculos ?? []).filter((v) => v.activo).map((v) => ({ valor: v.id, etiqueta: v.nombre ?? "Vehículo" }));

  return (
    <>
      {puede("gestionarPrevenciones", usuario) && (
        <div className="mb-4">
          <Desplegable titulo="Registrar falla">
            <p className="mb-4 text-sm texto-tenue">
              Mientras esté pendiente, se mostrará al reservar o asignar el vehículo y habrá que confirmar su revisión antes de cada salida.
              Si la falla impide usarlo, cambie además su estado a «En mantenimiento» o «Fuera de servicio» en Vehículos.
            </p>
            <FormularioOperacion
              campos={camposPrevencionConVehiculo(activos)}
              accion={registrarPrevencion.bind(null, null)}
              textoEnviar="Registrar falla"
              prefijo="prevencion-"
            />
          </Desplegable>
        </div>
      )}
      <FormularioFiltros
        filtros={filtros}
        estados={FILTROS_PREVENCIONES}
        placeholder="Falla o cierre…"
        extras={[{ nombre: "vehiculo", etiqueta: "Vehículo", opciones: filtroVehiculo, valor: vehiculo }]}
      />
      {pendientes !== null && pendientes > 0 && (
        <p role="status" className="aviso aviso-advertencia mb-4">
          {pendientes === 1 ? "Hay 1 falla pendiente" : `Hay ${pendientes} fallas pendientes`}. Ciérrela cuando se repare o si no era una falla.
        </p>
      )}
      {error ? (
        <p role="alert" className="aviso aviso-error">No se pudieron cargar las prevenciones.</p>
      ) : (
        <Tabla
          filas={filas}
          enlace={(p) => `/prevenciones/${p.id}`}
          vacio={filtros.estado === "pendiente" ? "No hay fallas pendientes." : "No hay fallas que coincidan con el filtro."}
          columnas={[
            { clave: "fecha", etiqueta: "Registrada", celda: (p) => formatearFechaHora(p.created_at) },
            { clave: "vehiculo", etiqueta: "Vehículo", celda: (p) => p.vehiculos?.nombre ?? "—" },
            { clave: "falla", etiqueta: "Falla", celda: (p) => <span className="break-words">{p.descripcion}</span> },
            { clave: "estado", etiqueta: "Estado", celda: (p) => <InsigniaPrevencion estado={p.estado} /> },
            {
              clave: "revisiones",
              etiqueta: "Revisada antes de salir",
              numerica: true,
              celda: (p) => {
                const veces = p.revisiones_prevencion?.[0]?.count ?? 0;
                return veces === 0 ? "—" : veces === 1 ? "1 vez" : `${veces} veces`;
              },
            },
            {
              clave: "cierre",
              etiqueta: "Cierre",
              celda: (p) =>
                p.cerrada_en ? (
                  <span className="flex flex-col">
                    <span>{formatearFechaHora(p.cerrada_en)}</span>
                    {p.nota_cierre && <span className="text-sm texto-tenue">{p.nota_cierre}</span>}
                  </span>
                ) : (
                  "—"
                ),
            },
          ]}
        />
      )}
      {(data?.length ?? 0) > LIMITE && <p className="mt-3 text-sm texto-tenue">Se muestran las primeras {LIMITE}; use los filtros para acotar.</p>}
    </>
  );
}

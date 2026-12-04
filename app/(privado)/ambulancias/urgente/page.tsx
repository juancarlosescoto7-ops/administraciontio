import { randomUUID } from "node:crypto";
import { Suspense } from "react";
import { camposSolicitud } from "@/lib/ambulancias/definiciones";
import { puede, puedeEditar } from "@/lib/auth/roles";
import { requerirUsuario } from "@/lib/auth/sesion";
import { estadoInicial } from "@/lib/catalogos/estado";
import { valoresDesdeRegistro } from "@/lib/catalogos/validacion";
import { aFechaHoraLocal, hoyEnTegucigalpa } from "@/lib/formato";
import { FormularioUrgente } from "@/components/ambulancias/formulario-urgente";
import { Cargando, Encabezado, SinPermiso } from "@/components/encabezado";

export default function PaginaTrasladoUrgente() {
  return (
    <>
      <Encabezado
        titulo="Traslado urgente"
        descripcion="Lo mínimo para despachar la ambulancia. El resto se completa después en la ficha del traslado."
        volver={{ href: "/ambulancias", etiqueta: "Traslados" }}
      />
      <Suspense fallback={<Cargando />}>
        <Contenido />
      </Suspense>
    </>
  );
}

async function Contenido() {
  const usuario = await requerirUsuario();
  if (!puede("gestionarTraslados", usuario)) {
    return <SinPermiso mensaje="Su rol permite consultar traslados, no registrarlos." />;
  }
  const ahora = new Date();
  const campos = camposSolicitud({
    tipo: "particular",
    beneficiarios: [],
    ahora: aFechaHoraLocal(ahora),
  });

  return (
    <div className="tarjeta p-4 sm:p-6">
      <FormularioUrgente
        campos={campos}
        estadoInicial={estadoInicial(valoresDesdeRegistro({ campos }, null))}
        idempotencia={randomUUID()}
        hoy={hoyEnTegucigalpa()}
        puedeCrearCliente={puedeEditar("clientes", usuario)}
      />
    </div>
  );
}

"use client";

import Link from "next/link";
import { useActionState, useEffect, useState, useTransition } from "react";
import {
  buscarClientesUrgencia,
  crearClienteUrgencia,
  membresiasUrgencia,
  registrarTrasladoUrgente,
  type ClienteUrgencia,
  type MembresiaUrgencia,
} from "@/lib/ambulancias/urgente";
import type { Campo } from "@/lib/catalogos/definiciones";
import type { EstadoFormulario } from "@/lib/catalogos/estado";
import { CampoFormulario } from "@/components/catalogos/formulario-catalogo";
import { useHidratado } from "@/components/use-hidratado";

const ETIQUETA_ESTADO: Record<string, string> = { activa: "activa", suspendida: "suspendida por morosidad" };

/**
 * Traslado urgente en una pantalla: dónde, quién (buscar o registrar el
 * cliente aquí mismo), cubierto o particular, hora (ahora) y recursos. Lo
 * demás se completa después en la ficha del traslado.
 */
export function FormularioUrgente({
  campos,
  estadoInicial,
  idempotencia,
  hoy,
  puedeCrearCliente,
}: {
  campos: readonly Campo[];
  estadoInicial: EstadoFormulario;
  idempotencia: string;
  hoy: string;
  puedeCrearCliente: boolean;
}) {
  const [estado, despachar, pendiente] = useActionState(registrarTrasladoUrgente, estadoInicial);
  const hidratado = useHidratado();
  const [cliente, setCliente] = useState<ClienteUrgencia | null>(null);
  const [membresias, setMembresias] = useState<MembresiaUrgencia[]>([]);
  const [membresiaId, setMembresiaId] = useState<string>("");

  const campo = (nombre: string) => campos.find((c) => c.nombre === nombre);
  const pintar = (nombre: string, cambios: Partial<Campo> = {}) => {
    const definicion = campo(nombre);
    if (!definicion) return null;
    return (
      <CampoFormulario
        key={`${nombre}-${estado.revision}`}
        campo={{ ...definicion, ...cambios }}
        valor={estado.valores[nombre] ?? ""}
        error={estado.errores[nombre]}
        hoy={hoy}
        prefijo=""
      />
    );
  };

  async function elegir(elegido: ClienteUrgencia | null) {
    setCliente(elegido);
    setMembresiaId("");
    setMembresias(elegido ? await membresiasUrgencia(elegido.id) : []);
  }

  const membresia = membresias.find((m) => m.id === membresiaId) ?? null;

  return (
    <form action={despachar} className="flex flex-col gap-6" noValidate>
      <input type="hidden" name="idempotencia" value={idempotencia} />
      <input type="hidden" name="cliente_id" value={cliente?.id ?? ""} />
      <input type="hidden" name="membresia_id" value={membresiaId} />

      <fieldset className="grid grid-cols-1 gap-x-5 gap-y-4 sm:grid-cols-2">
        <legend className="mb-3 font-semibold">1. ¿Dónde?</legend>
        {pintar("origen", { etiqueta: "Origen (dónde recoger al paciente)" })}
        {pintar("destino", { ayuda: "Puede completarse después; se exige para iniciar." })}
      </fieldset>

      <fieldset className="flex flex-col gap-4 border-t border-borde pt-5">
        <legend className="mb-3 font-semibold">2. ¿Quién?</legend>
        <SelectorCliente cliente={cliente} alElegir={elegir} puedeCrear={puedeCrearCliente} error={estado.errores.cliente_id} />

        {cliente && (
          <div className="flex flex-col gap-3">
            <p className="text-sm font-medium">Tipo de servicio</p>
            <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
              {membresias.map((m) => (
                <label key={m.id} className={`boton ${membresiaId === m.id ? "boton-primario" : "boton-secundario"} cursor-pointer`}>
                  <input type="radio" name="tipo_urgente" className="sr-only" checked={membresiaId === m.id} onChange={() => setMembresiaId(m.id)} />
                  Cubierto: {m.plan} ({ETIQUETA_ESTADO[m.estado] ?? m.estado})
                </label>
              ))}
              <label className={`boton ${membresiaId === "" ? "boton-primario" : "boton-secundario"} cursor-pointer`}>
                <input type="radio" name="tipo_urgente" className="sr-only" checked={membresiaId === ""} onChange={() => setMembresiaId("")} />
                Servicio particular
              </label>
            </div>
            {membresias.length === 0 && <p className="text-sm texto-tenue">El cliente no tiene membresías vigentes: se registra como particular.</p>}
            {membresia && (
              <p className="text-sm texto-tenue">
                La cobertura y el cupo se validan al registrar. Si no hay cobertura, la solicitud se guarda igual y podrá revisarse después.
              </p>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 gap-x-5 gap-y-4 sm:grid-cols-2">
          {membresia ? (
            <CampoFormulario
              key={`beneficiario-${membresia.id}-${estado.revision}`}
              campo={{
                nombre: "beneficiario_id",
                etiqueta: "Paciente (beneficiario)",
                tipo: "seleccion",
                requerido: true,
                opciones: membresia.beneficiarios.map((b) => ({ valor: b.id, etiqueta: b.nombre })),
              }}
              valor={membresia.beneficiarios.length === 1 ? membresia.beneficiarios[0].id : (estado.valores.beneficiario_id ?? "")}
              error={estado.errores.beneficiario_id}
              hoy={hoy}
              prefijo=""
            />
          ) : (
            <>
              {pintar("pasajero", { etiqueta: "Paciente", ayuda: "Nombre de la persona que se traslada." })}
              {pintar("precio", { ayuda: "Opcional ahora; se exige antes de finalizar." })}
            </>
          )}
        </div>
      </fieldset>

      <fieldset className="grid grid-cols-1 gap-x-5 gap-y-4 border-t border-borde pt-5 sm:grid-cols-2">
        <legend className="mb-3 font-semibold">3. ¿Cuándo y con qué?</legend>
        {pintar("inicio", { etiqueta: "Fecha y hora (ahora)" })}
        {pintar("minutos")}
        {pintar("vehiculo_id", { seccion: undefined, ayuda: "Necesaria para iniciar." })}
        {pintar("conductor_id", { ayuda: "Necesario para iniciar." })}
        {pintar("motivo", { etiqueta: "Motivo o descripción (opcional)" })}
      </fieldset>

      {estado.error && (
        <p role="alert" className={`aviso ${Object.keys(estado.errores).length > 0 ? "aviso-advertencia" : "aviso-error"}`}>
          {estado.error}
        </p>
      )}

      <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
        <Link href="/ambulancias" className="boton boton-secundario">
          Cancelar
        </Link>
        <button type="submit" className="boton boton-peligro" disabled={pendiente || !hidratado}>
          {pendiente ? "Guardando…" : "Registrar traslado urgente"}
        </button>
      </div>
    </form>
  );
}

function SelectorCliente({
  cliente,
  alElegir,
  puedeCrear,
  error,
}: {
  cliente: ClienteUrgencia | null;
  alElegir: (cliente: ClienteUrgencia | null) => void;
  puedeCrear: boolean;
  error: string | undefined;
}) {
  const [consulta, setConsulta] = useState("");
  const [resultados, setResultados] = useState<ClienteUrgencia[]>([]);
  const [nuevo, setNuevo] = useState<{ nombre: string; telefono: string } | null>(null);
  const [similares, setSimilares] = useState<ClienteUrgencia[]>([]);
  const [aviso, setAviso] = useState<string | null>(null);
  const [creando, iniciar] = useTransition();

  useEffect(() => {
    if (consulta.trim().length < 2) return;
    let vigente = true;
    const temporizador = setTimeout(() => {
      buscarClientesUrgencia(consulta).then((lista) => {
        if (vigente) setResultados(lista);
      });
    }, 300);
    return () => {
      vigente = false;
      clearTimeout(temporizador);
    };
  }, [consulta]);

  if (cliente) {
    return (
      <p className="flex flex-wrap items-center gap-2">
        <span>
          Cliente: <span className="font-semibold">{cliente.nombre}</span>
          {cliente.detalle && <span className="texto-tenue"> · {cliente.detalle}</span>}
        </span>
        <button type="button" className="text-sm text-enlace underline" onClick={() => alElegir(null)}>
          cambiar
        </button>
      </p>
    );
  }

  function crear(confirmar: boolean) {
    if (!nuevo) return;
    setAviso(null);
    iniciar(async () => {
      const respuesta = await crearClienteUrgencia(nuevo.nombre, nuevo.telefono, confirmar);
      if (respuesta.error) setAviso(respuesta.error);
      else if (respuesta.similares.length) setSimilares(respuesta.similares);
      else if (respuesta.cliente) {
        setNuevo(null);
        setSimilares([]);
        alElegir(respuesta.cliente);
      }
    });
  }

  if (nuevo) {
    return (
      <div className="flex flex-col gap-3 rounded-lg border border-borde p-4">
        <p className="font-medium">Cliente nuevo (quien contrata o llama)</p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="campo">
            <span className="campo-etiqueta">Nombre *</span>
            <input className="entrada" value={nuevo.nombre} maxLength={200} onChange={(e) => setNuevo({ ...nuevo, nombre: e.target.value })} />
          </label>
          <label className="campo">
            <span className="campo-etiqueta">Teléfono</span>
            <input className="entrada" type="tel" value={nuevo.telefono} maxLength={30} onChange={(e) => setNuevo({ ...nuevo, telefono: e.target.value })} />
          </label>
        </div>
        {similares.length > 0 && (
          <div role="alert" className="aviso aviso-advertencia flex flex-col gap-2 text-sm">
            <p className="font-medium">Ya existen clientes con un nombre parecido. ¿Es alguno de ellos?</p>
            <ul className="flex flex-col gap-1">
              {similares.map((s) => (
                <li key={s.id}>
                  <button type="button" className="underline" onClick={() => alElegir(s)}>
                    {s.nombre}
                    {s.detalle ? ` · ${s.detalle}` : ""}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {aviso && (
          <p role="alert" className="campo-error">
            {aviso}
          </p>
        )}
        <div className="flex flex-wrap gap-2">
          <button type="button" className="boton boton-primario" disabled={creando} onClick={() => crear(similares.length > 0)}>
            {creando ? "Registrando…" : similares.length > 0 ? "Es otra persona: registrarla" : "Registrar y elegir"}
          </button>
          <button type="button" className="boton boton-secundario" onClick={() => { setNuevo(null); setSimilares([]); }}>
            Volver a buscar
          </button>
        </div>
      </div>
    );
  }

  const visibles = consulta.trim().length >= 2 ? resultados : [];
  return (
    <div className="flex flex-col gap-2">
      <label className="campo">
        <span className="campo-etiqueta">Cliente (titular de la membresía o quien contrata) *</span>
        <input
          className="entrada"
          type="search"
          value={consulta}
          onChange={(e) => setConsulta(e.target.value)}
          placeholder="Nombre, identificación o teléfono…"
          aria-invalid={error ? true : undefined}
        />
      </label>
      {error && <p className="campo-error">{error}</p>}
      {visibles.length > 0 && (
        <ul className="tarjeta divide-y divide-[var(--borde)] overflow-hidden">
          {visibles.map((c) => (
            <li key={c.id}>
              <button type="button" className="fila-enlace flex w-full flex-col px-4 py-2.5 text-left" onClick={() => alElegir(c)}>
                <span className="font-medium">{c.nombre}</span>
                {c.detalle && <span className="text-sm texto-tenue">{c.detalle}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      {puedeCrear && consulta.trim().length >= 2 && (
        <button type="button" className="boton boton-secundario w-fit" onClick={() => setNuevo({ nombre: consulta.trim(), telefono: "" })}>
          + Registrar cliente nuevo: «{consulta.trim()}»
        </button>
      )}
    </div>
  );
}

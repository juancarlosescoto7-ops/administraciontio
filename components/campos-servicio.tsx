"use client";

// Campos de las pantallas de servicio (alquiler, transporte, traslado): todo
// en un mismo formulario, sin recargar. El vehículo y el conductor se eligen
// en tarjetas que muestran en vivo si están libres en el horario elegido; la
// tarifa escribe el precio propuesto y la devolución puede calcularse con una
// duración.

import { useEffect, useRef, useState, type RefObject } from "react";
import type { Campo, RecursoCampo, TarifaCampo } from "@/lib/catalogos/definiciones";
import { consultarRecursos, type ConsultaRecursos, type RecursoDisponible } from "@/lib/disponibilidad/acciones";
import { diasAlquiler, precioSugerido } from "@/lib/alquileres/definiciones";
import { minutosDesdeDuracion, type UnidadDuracion } from "@/lib/duracion";
import { aFechaHoraLocal, formatearMoneda, momentoDesdeLocal } from "@/lib/formato";

const PATRON_LOCAL = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

type Intervalo = { inicio: string; fin: string };

function leerCampo(formulario: HTMLFormElement, nombre: string): string {
  const control = formulario.elements.namedItem(nombre);
  return control instanceof HTMLInputElement || control instanceof HTMLSelectElement ? control.value : "";
}

/** Horario del servicio según el formulario: entrega/devolución o inicio + minutos. */
function intervaloDelFormulario(formulario: HTMLFormElement): Intervalo | null {
  const local = (nombre: string) => {
    const valor = leerCampo(formulario, nombre);
    return PATRON_LOCAL.test(valor) ? momentoDesdeLocal(valor) : null;
  };
  if (formulario.elements.namedItem("entrega") || formulario.elements.namedItem("devolucion")) {
    const inicio = local("entrega");
    const fin = local("devolucion");
    return inicio && fin && Date.parse(fin) > Date.parse(inicio) ? { inicio, fin } : null;
  }
  const inicio = local("inicio");
  const minutos = Number(leerCampo(formulario, "minutos"));
  if (!inicio || !Number.isInteger(minutos) || minutos < 1) return null;
  return { inicio, fin: new Date(Date.parse(inicio) + minutos * 60_000).toISOString() };
}

/** Avisa (con espera breve) cuando cambia cualquier campo del formulario que contiene `raiz`. */
function useCambiosFormulario(
  raiz: RefObject<HTMLElement | null>,
  alCambiar: (formulario: HTMLFormElement, cambiado: string | null) => void,
  espera = 350,
) {
  const ultimo = useRef(alCambiar);
  useEffect(() => {
    ultimo.current = alCambiar;
  });
  useEffect(() => {
    const formulario = raiz.current?.closest("form");
    if (!formulario) return;
    let temporizador: ReturnType<typeof setTimeout> | undefined;
    const programar = (evento: Event) => {
      const objetivo = evento.target;
      const cambiado = objetivo instanceof HTMLInputElement || objetivo instanceof HTMLSelectElement ? objetivo.name : null;
      clearTimeout(temporizador);
      temporizador = setTimeout(() => ultimo.current(formulario, cambiado), espera);
    };
    formulario.addEventListener("input", programar);
    formulario.addEventListener("change", programar);
    temporizador = setTimeout(() => ultimo.current(formulario, null), 0);
    return () => {
      clearTimeout(temporizador);
      formulario.removeEventListener("input", programar);
      formulario.removeEventListener("change", programar);
    };
  }, [raiz, espera]);
}

// El vehículo y el conductor consultan lo mismo: una sola llamada por horario.
const consultas = new Map<string, { momento: number; promesa: Promise<ConsultaRecursos> }>();
const VIGENCIA_MS = 15_000;

function consultar(recurso: RecursoCampo, intervalo: Intervalo): Promise<ConsultaRecursos> {
  const clave = [recurso.actividad, intervalo.inicio, intervalo.fin, recurso.origen?.tipo ?? "", recurso.origen?.id ?? ""].join("|");
  const ahora = Date.now();
  const guardada = consultas.get(clave);
  if (guardada && ahora - guardada.momento < VIGENCIA_MS) return guardada.promesa;
  if (consultas.size > 30) consultas.clear();
  const promesa = consultarRecursos(recurso.actividad, intervalo.inicio, intervalo.fin, recurso.origen ?? null).catch(() => ({
    recursos: null,
    error: "No se pudo consultar la disponibilidad.",
  }));
  consultas.set(clave, { momento: ahora, promesa });
  return promesa;
}

function Etiqueta({ campo }: { campo: Campo }) {
  return (
    <>
      {campo.etiqueta}
      {campo.requerido && (
        <span aria-hidden="true" className="campo-obligatorio">
          {" "}
          *
        </span>
      )}
    </>
  );
}

function PieCampo({ id, campo, error, texto }: { id: string; campo: Campo; error?: string; texto?: string | null }) {
  if (error) {
    return (
      <p id={`${id}-error`} className="campo-error">
        {error}
      </p>
    );
  }
  const ayuda = texto ?? campo.ayuda;
  return ayuda ? (
    <p id={`${id}-ayuda`} className="campo-ayuda">
      {ayuda}
    </p>
  ) : null;
}

// --- Vehículo o conductor -------------------------------------------------

type EstadoConsulta = { cargando: boolean; intervalo: Intervalo | null; resultado: ConsultaRecursos | null };

export function SelectorRecurso({
  campo,
  recurso,
  valor,
  error,
  id,
}: {
  campo: Campo;
  recurso: RecursoCampo;
  valor: string;
  error?: string;
  id: string;
}) {
  const raiz = useRef<HTMLFieldSetElement>(null);
  const [elegido, setElegido] = useState(valor);
  const [estado, setEstado] = useState<EstadoConsulta>({ cargando: true, intervalo: null, resultado: null });
  const vigente = useRef("");

  useCambiosFormulario(raiz, (formulario) => {
    const intervalo = recurso.intervalo ?? intervaloDelFormulario(formulario);
    const clave = intervalo ? `${intervalo.inicio}|${intervalo.fin}` : "";
    if (clave === vigente.current) return;
    vigente.current = clave;
    if (!intervalo) {
      setEstado({ cargando: false, intervalo: null, resultado: null });
      return;
    }
    setEstado((anterior) => ({ ...anterior, cargando: true, intervalo }));
    consultar(recurso, intervalo).then((resultado) => {
      if (vigente.current === clave) setEstado({ cargando: false, intervalo, resultado });
    });
  });

  const todos = (estado.resultado?.recursos ?? []).filter((r) => r.tipo === recurso.tipo);
  // Primero los libres; los ocupados se ven, pero no se pueden elegir.
  const lista = [...todos.filter((r) => r.disponible), ...todos.filter((r) => !r.disponible)];
  const libres = todos.filter((r) => r.disponible).length;
  const elegidoOcupado = todos.find((r) => r.id === elegido && !r.disponible);
  const elegidoConFallas = todos.find((r) => r.id === elegido && r.fallas.length > 0);
  const sinIntervalo = !estado.cargando && !estado.intervalo;
  const plural = recurso.tipo === "conductor" ? "conductores" : recurso.actividad === "ambulancias" ? "ambulancias" : "vehículos";
  const idAyuda = error ? `${id}-error` : campo.ayuda ? `${id}-ayuda` : undefined;

  return (
    <fieldset ref={raiz} id={id} className="flex flex-col gap-2 sm:col-span-2" aria-describedby={idAyuda} aria-invalid={error ? true : undefined} data-selector-recurso={campo.nombre}>
      <legend className="campo-etiqueta mb-1.5">
        <Etiqueta campo={campo} />
      </legend>
      <p className="text-sm texto-tenue" aria-live="polite">
        {sinIntervalo
          ? recurso.actividad === "alquileres"
            ? "Indique la entrega y la devolución para ver qué vehículos están libres."
            : "Indique la fecha, la hora y la duración para ver la disponibilidad."
          : estado.cargando && !estado.resultado
            ? "Consultando disponibilidad…"
            : estado.resultado?.error
              ? estado.resultado.error
              : `${libres} de ${todos.length} ${plural} libres en ese horario.`}
      </p>
      {elegidoOcupado && (
        <p role="alert" className="aviso aviso-advertencia text-sm">
          {elegidoOcupado.nombre} está ocupado en ese horario{elegidoOcupado.detalle ? ` (${elegidoOcupado.detalle})` : ""}. Elija otro o cambie el horario.
        </p>
      )}
      {elegidoConFallas && (
        <div role="status" className="aviso aviso-advertencia text-sm">
          <p className="font-medium">
            {elegidoConFallas.nombre} tiene {elegidoConFallas.fallas.length === 1 ? "1 falla reportada" : `${elegidoConFallas.fallas.length} fallas reportadas`}. Antes
            de salir habrá que confirmar que se revisaron:
          </p>
          <ul className="mt-1 list-disc pl-5">
            {elegidoConFallas.fallas.map((falla, indice) => (
              <li key={indice}>{falla}</li>
            ))}
          </ul>
        </div>
      )}
      {/* Valor ya elegido mientras aún no hay lista (sin fechas o consultando). */}
      {elegido && !todos.some((r) => r.id === elegido) && <input type="hidden" name={campo.nombre} value={elegido} />}
      {(lista.length > 0 || !campo.requerido) && !sinIntervalo && (
        <div className={`grid grid-cols-1 gap-2 sm:grid-cols-2 xl:grid-cols-3 ${estado.cargando ? "opacity-60" : ""}`}>
          {!campo.requerido && (
            <TarjetaRecurso nombre={campo.nombre} valor="" titulo="Sin asignar" elegido={elegido === ""} onElegir={() => setElegido("")} />
          )}
          {lista.map((r) => (
            <TarjetaRecurso
              key={r.id}
              nombre={campo.nombre}
              valor={r.id}
              titulo={r.nombre}
              recurso={r}
              elegido={elegido === r.id}
              onElegir={() => setElegido(r.id)}
            />
          ))}
        </div>
      )}
      {!estado.cargando && estado.resultado?.recursos && todos.length === 0 && (
        <p className="text-sm texto-tenue">No hay {plural} activos y operativos.</p>
      )}
      <PieCampo id={id} campo={campo} error={error} />
    </fieldset>
  );
}

function TarjetaRecurso({
  nombre,
  valor,
  titulo,
  recurso,
  elegido,
  onElegir,
}: {
  nombre: string;
  valor: string;
  titulo: string;
  recurso?: RecursoDisponible;
  elegido: boolean;
  onElegir: () => void;
}) {
  // Un ocupado ya elegido sigue marcado (y se envía) para que la base lo rechace con su motivo.
  const bloqueado = recurso !== undefined && !recurso.disponible && !elegido;
  return (
    <label
      className={`flex items-start gap-3 rounded-lg border p-3 transition-colors ${
        elegido ? "border-primario bg-primario-suave" : "border-borde"
      } ${bloqueado ? "cursor-not-allowed opacity-60" : "cursor-pointer hover:border-[var(--borde-fuerte)]"}`}
    >
      <input type="radio" name={nombre} value={valor} checked={elegido} disabled={bloqueado} onChange={onElegir} className="mt-0.5 h-4 w-4 shrink-0" />
      <span className="min-w-0 flex-1">
        <span className="block break-words font-medium">{titulo}</span>
        {recurso && !recurso.disponible && recurso.detalle && <span className="block text-xs texto-tenue">{recurso.detalle}</span>}
        {recurso && recurso.fallas.length > 0 && (
          <span className="mt-1 block text-xs">
            <span className="insignia insignia-advertencia">{recurso.fallas.length === 1 ? "1 falla reportada" : `${recurso.fallas.length} fallas reportadas`}</span>
            <span className="mt-0.5 block texto-tenue">{recurso.fallas.join(" · ")}</span>
          </span>
        )}
      </span>
      {recurso && (
        <span className={`insignia shrink-0 ${recurso.disponible ? "insignia-activo" : "insignia-advertencia"}`}>
          {recurso.disponible ? "Libre" : "Ocupado"}
        </span>
      )}
    </label>
  );
}

// --- Tarifa que propone el precio -----------------------------------------

export function CampoTarifa({
  campo,
  tarifas,
  valor,
  id,
  comunes,
}: {
  campo: Campo;
  tarifas: readonly TarifaCampo[];
  valor: string;
  id: string;
  comunes: Record<string, unknown>;
}) {
  const raiz = useRef<HTMLSelectElement>(null);
  const [tarifaId, setTarifaId] = useState(valor);
  const [nota, setNota] = useState<string | null>(null);
  // Último precio escrito por la tarifa: si el usuario lo cambió, no se pisa.
  const propuesto = useRef<string | null>(null);

  function proponer(formulario: HTMLFormElement, id: string, forzar: boolean) {
    const tarifa = tarifas.find((t) => t.valor === id);
    const control = formulario.elements.namedItem("precio");
    if (!tarifa || !(control instanceof HTMLInputElement)) {
      setNota(null);
      propuesto.current = null;
      return;
    }
    const intervalo = tarifa.porDia ? intervaloDelFormulario(formulario) : null;
    const dias = intervalo ? diasAlquiler(intervalo.inicio, intervalo.fin) : 1;
    const precio = precioSugerido(tarifa.precio, dias);
    setNota(
      tarifa.porDia
        ? intervalo
          ? `${dias} ${dias === 1 ? "día" : "días"} × ${formatearMoneda(tarifa.precio)} = ${formatearMoneda(precio)}. Bloques de 24 horas iniciados, mínimo 1. Puede ajustar el precio.`
          : `${formatearMoneda(tarifa.precio)} por día: indique la entrega y la devolución para calcular el total.`
        : `Propone ${formatearMoneda(precio)}. Puede ajustar el precio.`,
    );
    if (Number(tarifa.precio) <= 0) return;
    const actual = control.value.trim();
    if (!forzar && actual !== "" && actual !== propuesto.current) return;
    if (actual === precio) {
      propuesto.current = precio;
      return;
    }
    propuesto.current = precio;
    control.value = precio;
    // El resumen de bonos y gastos lee el precio con este evento.
    control.dispatchEvent(new Event("input", { bubbles: true }));
  }

  // Al cambiar las fechas, un precio por día se recalcula (si no se editó a mano).
  useCambiosFormulario(raiz, (formulario) => {
    if (tarifaId) proponer(formulario, tarifaId, false);
  });

  return (
    <div className="campo">
      <label htmlFor={id} className="campo-etiqueta">
        <Etiqueta campo={campo} />
      </label>
      <select
        {...comunes}
        ref={raiz}
        className="entrada"
        value={tarifaId}
        onChange={(e) => {
          setTarifaId(e.target.value);
          if (e.target.form) proponer(e.target.form, e.target.value, true);
        }}
      >
        <option value="">Sin tarifa (precio manual)</option>
        {tarifas.map((t) => (
          <option key={t.valor} value={t.valor}>
            {t.etiqueta}
          </option>
        ))}
      </select>
      <PieCampo id={id} campo={campo} texto={nota} />
    </div>
  );
}

// --- Fecha final calculable por duración -----------------------------------

export function CampoFechaFin({
  campo,
  desde,
  valor,
  id,
  comunes,
  error,
}: {
  campo: Campo;
  desde: string;
  valor: string;
  id: string;
  comunes: Record<string, unknown>;
  error?: string;
}) {
  const raiz = useRef<HTMLInputElement>(null);
  const [fin, setFin] = useState(valor);
  const [cantidad, setCantidad] = useState("");
  const [unidad, setUnidad] = useState<UnidadDuracion>("dias");

  function calcular(formulario: HTMLFormElement | null, valorCantidad: string, valorUnidad: UnidadDuracion) {
    const inicio = formulario ? leerCampo(formulario, desde) : "";
    const minutos = minutosDesdeDuracion(valorCantidad, valorUnidad);
    if (!PATRON_LOCAL.test(inicio) || !minutos) return;
    const momento = Date.parse(momentoDesdeLocal(inicio)) + minutos * 60_000;
    if (Number.isFinite(momento)) setFin(aFechaHoraLocal(new Date(momento)));
  }

  // Si se indicó una duración y cambia el inicio, la devolución se mueve con él.
  useCambiosFormulario(raiz, (formulario, cambiado) => {
    if (cantidad && cambiado === desde) calcular(formulario, cantidad, unidad);
  }, 0);

  return (
    <div className="campo">
      <label htmlFor={id} className="campo-etiqueta">
        <Etiqueta campo={campo} />
      </label>
      <input
        {...comunes}
        ref={raiz}
        className="entrada"
        type="datetime-local"
        value={fin}
        onChange={(e) => {
          setFin(e.target.value);
          setCantidad("");
        }}
      />
      <div className="flex items-center gap-2">
        <label htmlFor={`${id}-duracion`} className="shrink-0 text-sm texto-tenue">
          o por duración
        </label>
        <input
          id={`${id}-duracion`}
          className="entrada min-w-0 flex-1"
          type="number"
          min="0"
          step="any"
          value={cantidad}
          onChange={(e) => {
            setCantidad(e.target.value);
            calcular(e.target.form, e.target.value, unidad);
          }}
        />
        <select
          className="entrada w-auto"
          aria-label="Unidad de la duración"
          value={unidad}
          onChange={(e) => {
            const nueva = e.target.value as UnidadDuracion;
            setUnidad(nueva);
            calcular(e.target.form, cantidad, nueva);
          }}
        >
          <option value="minutos">Minutos</option>
          <option value="horas">Horas</option>
          <option value="dias">Días</option>
        </select>
      </div>
      <PieCampo id={id} campo={campo} error={error} />
    </div>
  );
}

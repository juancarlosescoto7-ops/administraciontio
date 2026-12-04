import type { ReactNode } from "react";
import { Icono } from "@/components/iconos";

export type PasoServicio = { clave: string; etiqueta: string };

/**
 * Barra de avance de un servicio (traslado, transporte o alquiler) con el
 * siguiente paso a la vista: la acción que toca ahora queda arriba de la
 * ficha, sin buscarla entre las secciones plegadas.
 */
export function AvanceServicio({
  pasos,
  estado,
  cancelado = false,
  siguiente,
  descripcion,
  children,
  terminado = "Servicio terminado: no hay pasos pendientes.",
}: {
  pasos: readonly PasoServicio[];
  estado: string;
  cancelado?: boolean;
  /** Nombre del siguiente paso; sin él solo se muestra el avance. */
  siguiente?: string | null;
  descripcion?: ReactNode;
  /** Botón o formulario del siguiente paso. */
  children?: ReactNode;
  terminado?: string;
}) {
  const actual = pasos.findIndex((paso) => paso.clave === estado);
  const ultimo = pasos.length - 1;

  return (
    <section id="siguiente-paso" aria-labelledby="titulo-avance" className="tarjeta mb-6 flex scroll-mt-24 flex-col gap-4 p-4 sm:p-6">
      <h2 id="titulo-avance" className="sr-only">
        Avance del servicio
      </h2>
      <ol className="flex flex-wrap items-center gap-x-2 gap-y-3 text-sm">
        {pasos.map((paso, indice) => {
          const hecho = !cancelado && (indice < actual || (indice === actual && indice === ultimo));
          const enCurso = !cancelado && indice === actual && indice !== ultimo;
          return (
            <li key={paso.clave} className="flex items-center gap-2" aria-current={indice === actual && !cancelado ? "step" : undefined}>
              <span
                className={`flex size-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                  hecho
                    ? "bg-[var(--exito)] text-white"
                    : enCurso
                      ? "bg-[var(--foco)] text-white"
                      : "border border-[var(--borde-fuerte)] texto-tenue"
                }`}
              >
                {hecho ? <Icono nombre="finalizar" className="size-4" /> : indice + 1}
              </span>
              <span className={enCurso || (hecho && indice === actual) ? "font-semibold" : "texto-tenue"}>
                {paso.etiqueta}
                {hecho && <span className="sr-only"> (hecho)</span>}
                {enCurso && <span className="sr-only"> (estado actual)</span>}
              </span>
              {indice < ultimo && <span aria-hidden="true" className="mx-1 hidden h-px w-6 bg-[var(--borde-fuerte)] sm:block" />}
            </li>
          );
        })}
      </ol>

      {cancelado ? (
        <p className="text-sm">
          <span className="insignia insignia-inactivo">Cancelado</span> <span className="texto-tenue">El servicio no continúa.</span>
        </p>
      ) : siguiente ? (
        <div className="border-t border-borde pt-4">
          <h3 className="font-semibold">Siguiente paso: {siguiente}</h3>
          {descripcion && <div className="mt-1 text-sm texto-tenue">{descripcion}</div>}
          {children && <div className="mt-4">{children}</div>}
        </div>
      ) : (
        actual === ultimo && <p className="text-sm texto-tenue">{terminado}</p>
      )}
    </section>
  );
}

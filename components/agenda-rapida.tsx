import Link from "next/link";
import { sumarDias } from "@/lib/panel";

/**
 * Atajos de agenda sobre un listado de servicios: hoy, mañana, la semana y
 * los que siguen sin terminar. Solo arman los filtros ya existentes de la URL.
 */
export function AgendaRapida({
  ruta,
  hoy,
  actual,
}: {
  ruta: string;
  hoy: string;
  actual: { estado: string; desde: string | null; hasta: string | null };
}) {
  const manana = sumarDias(hoy, 1);
  const atajos = [
    { etiqueta: "Hoy", estado: "todos", desde: hoy, hasta: hoy },
    { etiqueta: "Mañana", estado: "todos", desde: manana, hasta: manana },
    { etiqueta: "Próximos 7 días", estado: "activos", desde: hoy, hasta: sumarDias(hoy, 6) },
    { etiqueta: "Sin terminar", estado: "activos", desde: null, hasta: null },
  ];
  return (
    <nav aria-label="Agenda" className="mb-4 -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
      {atajos.map((atajo) => {
        const parametros = new URLSearchParams({ estado: atajo.estado });
        if (atajo.desde) parametros.set("desde", atajo.desde);
        if (atajo.hasta) parametros.set("hasta", atajo.hasta);
        const elegido = actual.estado === atajo.estado && actual.desde === atajo.desde && actual.hasta === atajo.hasta;
        return (
          <Link
            key={atajo.etiqueta}
            href={`${ruta}?${parametros.toString()}`}
            aria-current={elegido ? "page" : undefined}
            className={`boton shrink-0 ${elegido ? "boton-primario" : "boton-secundario"}`}
          >
            {atajo.etiqueta}
          </Link>
        );
      })}
    </nav>
  );
}

/** Enlace a la acción que toca en la ficha («Iniciar», «Finalizar»…). */
export function EnlaceSiguientePaso({ href, texto }: { href: string; texto: string | null }) {
  if (!texto) return <span className="texto-tenue">—</span>;
  return (
    <Link href={`${href}#siguiente-paso`} className="font-medium whitespace-nowrap text-enlace hover:underline">
      {texto}
    </Link>
  );
}

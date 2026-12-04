import Link from "next/link";
import { textoFallas, type FallaPendiente } from "@/lib/flota/prevenciones";
import { formatearFechaHora } from "@/lib/formato";

/**
 * Fallas pendientes del vehículo asignado a un servicio que aún no sale.
 * `compacta`: dentro del formulario de salida, sin el texto explicativo.
 */
export function AvisoFallas({
  fallas,
  vehiculo,
  conConductor,
  compacta = false,
}: {
  fallas: readonly FallaPendiente[];
  vehiculo?: string | null;
  conConductor: boolean;
  compacta?: boolean;
}) {
  if (fallas.length === 0) return null;
  return (
    <div role="status" className="aviso aviso-advertencia mb-4">
      <p className="font-medium">
        {vehiculo ? `${vehiculo}: ` : ""}
        {textoFallas(fallas.length)}
        {compacta ? "" : conConductor ? ". El conductor debe revisarlas antes de salir." : ". Revíselas antes de entregarlo."}
      </p>
      <ul className="mt-1 list-disc pl-5">
        {fallas.map((falla) => (
          <li key={falla.id}>
            <Link href={`/prevenciones/${falla.id}`} className="hover:underline">
              {falla.descripcion}
            </Link>{" "}
            <span className="text-sm texto-tenue">({formatearFechaHora(falla.created_at)})</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

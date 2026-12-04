import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { COOKIE_SUCURSAL, sucursalValida } from "@/lib/sucursales/cookie";
import { requerirConfigSupabase } from "./config";
import type { Database } from "./tipos-bd";

/**
 * Cliente para Server Components, Server Actions y Route Handlers.
 * Crear uno nuevo por solicitud; no guardarlo en variables globales.
 * Usa la sesión del usuario: toda consulta queda sujeta a RLS.
 *
 * Envía la sucursal elegida en la barra (cabecera x-erp-sucursal). La base
 * solo la respeta si el usuario puede verla; para quien tiene una sola
 * sucursal no cambia nada.
 */
export async function createClient(opciones?: { sucursal?: string | null }) {
  const { url, publishableKey } = requerirConfigSupabase();
  const cookieStore = await cookies();
  // `sucursal` explícita: consulta de una sucursal concreta (comparativo del
  // panel); la base igualmente solo la respeta si el usuario puede verla.
  const sucursal =
    opciones?.sucursal !== undefined ? sucursalValida(opciones.sucursal) : sucursalValida(cookieStore.get(COOKIE_SUCURSAL)?.value);

  return createServerClient<Database>(url, publishableKey, {
    global: sucursal ? { headers: { "x-erp-sucursal": sucursal } } : undefined,
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options),
          );
        } catch {
          // Un Server Component no puede escribir cookies; proxy.ts refresca la sesión.
        }
      },
    },
  });
}

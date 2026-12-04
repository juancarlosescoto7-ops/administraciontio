import { cookies } from "next/headers";
import type { UsuarioActual } from "@/lib/auth/sesion";
import { createClient } from "@/lib/supabase/server";
import { COOKIE_SUCURSAL, sucursalValida } from "./cookie";

/** Qué sucursal se está viendo: la fija del usuario, la elegida en la barra o todas. */
export async function alcanceSucursal(usuario: UsuarioActual): Promise<{ nombre: string; todas: boolean }> {
  if (usuario.sucursal) return { nombre: usuario.sucursal.nombre, todas: false };
  const elegida = sucursalValida((await cookies()).get(COOKIE_SUCURSAL)?.value);
  if (elegida) {
    const supabase = await createClient();
    const { data } = await supabase.from("sucursales").select("nombre").eq("id", elegida).maybeSingle();
    if (data) return { nombre: data.nombre, todas: false };
  }
  return { nombre: "Todas las sucursales (consolidado)", todas: true };
}

"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { usuarioActivoOpcional } from "@/lib/auth/sesion";
import { createClient } from "@/lib/supabase/server";
import { COOKIE_SUCURSAL, sucursalValida } from "./cookie";

/**
 * Guarda la sucursal elegida en la barra («» = todas). Solo tiene efecto para
 * quien ve todas; la base vuelve a comprobar que pueda verla.
 */
export async function elegirSucursal(valor: string): Promise<{ error: string | null }> {
  const usuario = await usuarioActivoOpcional();
  if (!usuario) return { error: "Su sesión no está activa." };
  if (usuario.sucursal) return { error: "Su usuario trabaja solo en su sucursal." };

  const almacen = await cookies();
  const id = sucursalValida(valor);
  if (!id) {
    almacen.delete(COOKIE_SUCURSAL);
  } else {
    const supabase = await createClient();
    const { data } = await supabase.from("sucursales").select("id").eq("id", id).eq("activo", true).maybeSingle();
    if (!data) return { error: "Sucursal no disponible." };
    almacen.set(COOKIE_SUCURSAL, id, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 365,
    });
  }
  revalidatePath("/", "layout");
  return { error: null };
}

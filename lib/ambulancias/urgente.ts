"use server";

import { puede, puedeEditar } from "@/lib/auth/roles";
import { usuarioActivoOpcional } from "@/lib/auth/sesion";
import type { EstadoFormulario } from "@/lib/catalogos/estado";
import { esUuid } from "@/lib/catalogos/presentacion";
import { filtroBusqueda, limpiarBusqueda } from "@/lib/catalogos/validacion";
import { createClient } from "@/lib/supabase/server";
import type { TablesInsert } from "@/lib/supabase/tipos-bd";
import { registrarTraslado } from "./acciones";

// Traslado urgente: una sola pantalla. El cliente sigue siendo obligatorio
// (los cargos y la cobertura dependen de él), pero se busca o se registra
// sin salir del formulario. La cobertura se valida igual que siempre.

export type ClienteUrgencia = { id: string; nombre: string; detalle: string | null };
export type MembresiaUrgencia = {
  id: string;
  plan: string;
  estado: string;
  beneficiarios: { id: string; nombre: string }[];
};

export async function buscarClientesUrgencia(consulta: string): Promise<ClienteUrgencia[]> {
  const usuario = await usuarioActivoOpcional();
  if (!usuario || !puede("gestionarTraslados", usuario)) return [];
  const texto = limpiarBusqueda(consulta);
  if (texto.length < 2) return [];
  const supabase = await createClient();
  const { data } = await supabase
    .from("clientes")
    .select("id, nombre, identificacion, telefono")
    .eq("activo", true)
    .or(filtroBusqueda(["nombre", "identificacion", "telefono"], texto))
    .order("nombre")
    .limit(6);
  return (data ?? []).map((c) => ({ id: c.id, nombre: c.nombre, detalle: [c.identificacion, c.telefono].filter(Boolean).join(" · ") || null }));
}

/** Membresías no canceladas del cliente con sus beneficiarios activos (para ofrecer el traslado cubierto). */
export async function membresiasUrgencia(clienteId: string): Promise<MembresiaUrgencia[]> {
  const usuario = await usuarioActivoOpcional();
  if (!usuario || !puede("gestionarTraslados", usuario) || !esUuid(clienteId)) return [];
  const supabase = await createClient();
  const { data: membresias } = await supabase
    .from("saldos_membresias")
    .select("id, plan_nombre, estado")
    .eq("cliente_id", clienteId)
    .neq("estado", "cancelada")
    .order("created_at");
  const ids = (membresias ?? []).flatMap((m) => (m.id ? [m.id] : []));
  if (ids.length === 0) return [];
  const { data: vinculos } = await supabase
    .from("membresia_beneficiarios")
    .select("membresia_id, beneficiario_id, beneficiarios(nombre)")
    .in("membresia_id", ids)
    .eq("activo", true);
  return (membresias ?? []).flatMap((m) =>
    m.id
      ? [
          {
            id: m.id,
            plan: m.plan_nombre ?? "Membresía",
            estado: m.estado ?? "",
            beneficiarios: (vinculos ?? [])
              .filter((v) => v.membresia_id === m.id)
              .map((v) => ({ id: v.beneficiario_id, nombre: v.beneficiarios?.nombre ?? "—" })),
          },
        ]
      : [],
  );
}

/**
 * Alta rápida de un cliente (persona natural, nombre y teléfono). Si hay
 * clientes con nombre parecido, los devuelve para elegir uno y solo crea si
 * se confirma («evitar duplicados por advertencia»).
 */
export async function crearClienteUrgencia(
  nombre: string,
  telefono: string,
  confirmar: boolean,
): Promise<{ cliente: ClienteUrgencia | null; similares: ClienteUrgencia[]; error: string | null }> {
  const usuario = await usuarioActivoOpcional();
  if (!usuario || !puedeEditar("clientes", usuario)) return { cliente: null, similares: [], error: "Su rol no permite registrar clientes." };
  const limpio = nombre.trim().replace(/\s+/g, " ");
  const tel = telefono.trim();
  if (limpio.length < 2 || limpio.length > 200) return { cliente: null, similares: [], error: "Escriba el nombre del cliente." };
  if (tel.length > 30 || (tel && !/^[0-9+()\-\s]+$/.test(tel))) return { cliente: null, similares: [], error: "El teléfono no es válido." };

  const supabase = await createClient();
  if (!confirmar) {
    const { data } = await supabase
      .from("clientes")
      .select("id, nombre, identificacion, telefono")
      .or(filtroBusqueda(["nombre"], limpiarBusqueda(limpio)))
      .limit(5);
    if (data?.length) {
      return {
        cliente: null,
        similares: data.map((c) => ({ id: c.id, nombre: c.nombre, detalle: [c.identificacion, c.telefono].filter(Boolean).join(" · ") || null })),
        error: null,
      };
    }
  }
  const { data, error } = await supabase
    .from("clientes")
    // La sucursal la asigna el disparador de la base (la del usuario o la elegida en la barra).
    .insert({ nombre: limpio, telefono: tel || null, tipo: "natural" } as TablesInsert<"clientes">)
    .select("id, nombre, telefono")
    .single();
  if (error || !data) {
    const mensaje = error?.code === "22023" ? error.message : "No se pudo registrar el cliente.";
    return { cliente: null, similares: [], error: mensaje };
  }
  return { cliente: { id: data.id, nombre: data.nombre, detalle: data.telefono }, similares: [], error: null };
}

/** Registra el traslado con el cliente elegido: cubierto si se eligió una membresía, si no particular. */
export async function registrarTrasladoUrgente(anterior: EstadoFormulario, formData: FormData): Promise<EstadoFormulario> {
  const clienteId = formData.get("cliente_id");
  const membresia = formData.get("membresia_id");
  if (!esUuid(clienteId)) {
    return { ...anterior, revision: anterior.revision + 1, errores: { cliente_id: "Busque y elija el cliente, o regístrelo." }, error: "Falta el cliente." };
  }
  const membresiaId = typeof membresia === "string" && membresia !== "" ? membresia : null;
  if (membresiaId !== null && !esUuid(membresiaId)) return { ...anterior, revision: anterior.revision + 1, error: "Membresía no válida." };
  return registrarTraslado(clienteId, membresiaId, anterior, formData);
}

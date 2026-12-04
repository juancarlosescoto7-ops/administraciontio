import type { Database } from "@/lib/supabase/tipos-bd";
import { funcionActiva, type ClaveFuncion, type Restricciones } from "./permisos";

export type Rol = Database["public"]["Enums"]["rol_usuario"];

export const ROLES: readonly Rol[] = ["administrador", "operador", "finanzas"];

export const ETIQUETAS_ROL: Record<Rol, string> = {
  administrador: "Administrador",
  operador: "Operador",
  finanzas: "Finanzas",
};

/**
 * Quién pide el permiso: solo el rol (sin restricciones por usuario) o el
 * usuario con sus módulos y funciones apagados (ver permisos.ts). El rol es
 * el techo; lo apagado solo resta.
 */
export type Sujeto = Rol | ({ rol: Rol } & Restricciones);

function rolDe(sujeto: Sujeto): Rol {
  return typeof sujeto === "string" ? sujeto : sujeto.rol;
}

function activa(sujeto: Sujeto, funcion: string): boolean {
  return typeof sujeto === "string" || funcionActiva(sujeto, funcion);
}

export function esRol(valor: unknown): valor is Rol {
  return typeof valor === "string" && (ROLES as readonly string[]).includes(valor);
}

/**
 * Espejo en la aplicación de las políticas RLS de E1. Sirve para mostrar u
 * ocultar acciones y para rechazar temprano en el servidor; la autorización
 * definitiva la aplica siempre la base de datos.
 */
export const ROLES_EDICION = {
  clientes: ["administrador", "operador"],
  beneficiarios: ["administrador", "operador"],
  vehiculos: ["administrador", "operador"],
  conductores: ["administrador", "operador"],
  empleados: ["administrador", "finanzas"],
  proveedores: ["administrador", "operador", "finanzas"],
  planes: ["administrador"],
  tarifas: ["administrador"],
  cuentas_dinero: ["administrador"],
} as const satisfies Record<string, readonly Rol[]>;

export type ClaveCatalogo = keyof typeof ROLES_EDICION;

export function puedeEditar(clave: ClaveCatalogo, sujeto: Sujeto): boolean {
  return (ROLES_EDICION[clave] as readonly Rol[]).includes(rolDe(sujeto)) && activa(sujeto, `editar.${clave}`);
}

export function puedeAdministrarUsuarios(sujeto: Sujeto): boolean {
  return rolDe(sujeto) === "administrador" && activa(sujeto, "administrarUsuarios");
}

/**
 * Espejo de las verificaciones de rol de las funciones financieras de E2
 * (public.registrar_*, reversar_*, anular_*) y de la RLS de lectura.
 */
export const PERMISOS_FINANZAS = {
  /** Cobros y aplicación de saldo a favor. */
  registrarCobro: ["administrador", "operador", "finanzas"],
  /** Cargos administrativos (los de servicios llegarán en E3–E5). */
  registrarCargo: ["administrador"],
  /** Gastos y sus pagos. */
  gestionarGastos: ["administrador", "finanzas"],
  /**
   * Bonos y gastos de un servicio y su pago, desde el propio servicio
   * (public.registrar_gastos_de_servicio y registrar_pago_gasto_servicio):
   * quien registra el servicio también los registra (2026-11-05).
   */
  gestionarGastosServicio: ["administrador", "operador", "finanzas"],
  /** Bienes de la empresa: registro, pagos, baja, edición y depreciación (public.*_bien). */
  gestionarBienes: ["administrador", "finanzas"],
  /** Saldos y movimientos de caja/banco, gastos y asientos. */
  verTesoreria: ["administrador", "finanzas"],
  transferir: ["administrador", "finanzas"],
  /** Reportes consolidados: resultados, CxC/CxP, caja y bancos (public.reporte_*). */
  verReportes: ["administrador", "finanzas"],
  /**
   * Descuentos a clientes (2026-11-12): pactado al registrar el servicio o
   * sobre lo pendiente de un cargo, y su reverso (public.pactar_descuento,
   * otorgar_descuento y reversar_descuento).
   */
  otorgarDescuentos: ["administrador"],
  /** Reversos, anulaciones y saldos iniciales. */
  corregir: ["administrador"],
} as const satisfies Record<string, readonly Rol[]>;

/** Espejo de las verificaciones de rol de las funciones de membresías de E3. */
export const PERMISOS_MEMBRESIAS = {
  /** Alta de membresías y altas/bajas de beneficiarios. */
  registrarMembresia: ["administrador", "operador"],
  /** Condiciones particulares, edición de condiciones y cancelación. */
  gestionarMembresia: ["administrador"],
  /** Actualizar mensualidades: solo materializa lo que fijan las condiciones. */
  actualizarMensualidades: ["administrador", "operador", "finanzas"],
  /** Plantilla del contrato de membresía (public.guardar_plantilla_contrato). */
  gestionarContrato: ["administrador"],
} as const satisfies Record<string, readonly Rol[]>;

/** Espejo de las verificaciones de rol de las funciones de traslados de E4. */
export const PERMISOS_AMBULANCIAS = {
  /** Registrar, programar, asignar recursos, reprogramar, iniciar, finalizar y cancelar. */
  gestionarTraslados: ["administrador", "operador"],
  /** Correcciones sensibles: revertir un beneficio consumido. */
  corregirTraslados: ["administrador"],
} as const satisfies Record<string, readonly Rol[]>;

/** Espejo de las verificaciones de rol de las funciones de E5. */
export const PERMISOS_OPERACIONES = {
  /** Reservar, modificar, entregar, devolver y cancelar alquileres. */
  gestionarAlquileres: ["administrador", "operador"],
  /** Registrar, asignar, reprogramar, iniciar, finalizar y cancelar transportes. */
  gestionarTransportes: ["administrador", "operador"],
  /** Corregir un kilometraje de regreso menor que el de salida. */
  corregirKilometraje: ["administrador"],
  /** Registrar mantenimientos de vehículos (public.registrar_mantenimiento). */
  gestionarFlota: ["administrador", "operador"],
  /**
   * Prevenciones: registrar y cerrar fallas de los vehículos
   * (public.registrar_prevencion y cerrar_prevencion, 2026-11-16). La
   * confirmación de revisión al salir va con el permiso del servicio.
   */
  gestionarPrevenciones: ["administrador", "operador"],
} as const satisfies Record<string, readonly Rol[]>;

const PERMISOS = { ...PERMISOS_FINANZAS, ...PERMISOS_MEMBRESIAS, ...PERMISOS_AMBULANCIAS, ...PERMISOS_OPERACIONES };

export type Permiso = keyof typeof PERMISOS;
export type PermisoFinanzas = keyof typeof PERMISOS_FINANZAS;

export function puede(permiso: Permiso, sujeto: Sujeto): boolean {
  return (PERMISOS[permiso] as readonly Rol[]).includes(rolDe(sujeto)) && activa(sujeto, permiso);
}

/** Si el ROL permite una función del módulo de permisos (sin mirar lo apagado). */
export function rolPermiteFuncion(clave: ClaveFuncion, rol: Rol): boolean {
  if (clave === "administrarUsuarios") return puedeAdministrarUsuarios(rol);
  if (clave.startsWith("editar.")) return puedeEditar(clave.slice("editar.".length) as ClaveCatalogo, rol);
  return puede(clave as Permiso, rol);
}

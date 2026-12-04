import { cookies } from "next/headers";
import type { ReactNode } from "react";
import { Suspense } from "react";
import { accesosRapidos } from "@/lib/accesos";
import { presentarAcceso } from "@/lib/auth/acceso";
import { ETIQUETAS_ROL } from "@/lib/auth/roles";
import { requerirUsuario, type UsuarioActual } from "@/lib/auth/sesion";
import { gruposNavegacion } from "@/lib/navegacion";
import { COOKIE_SUCURSAL, sucursalValida } from "@/lib/sucursales/cookie";
import { createClient } from "@/lib/supabase/server";
import { Navegacion } from "@/components/navegacion";
import type { DatosSucursal } from "@/components/sucursales/selector-sucursal";
import { MarcaIcono, MarcaLogo } from "@/components/marca";
import { AvisoSucursalRegistro } from "@/components/sucursales/aviso-sucursal-registro";
import { CajasProvider } from "@/components/plegable";
import { AvisoClienteNuevo } from "@/components/aviso-cliente-nuevo";
import { AvisoCobro } from "@/components/aviso-cobro";
import { BotonCobroMovil } from "@/components/boton-cobro-movil";
import { rutaPermitida } from "@/lib/auth/permisos";
import { puede } from "@/lib/auth/roles";

export default function LayoutPrivado({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col transition-[padding] duration-200 xl:pl-[var(--ancho-menu)]">
      <a href="#contenido" className="saltar-contenido">
        Saltar al contenido
      </a>
      <Suspense fallback={<MarcoProvisional />}>
        <BarraNavegacion />
      </Suspense>
      <main id="contenido" tabIndex={-1} className="min-w-0 flex-1 px-4 py-6 outline-none sm:px-6 lg:px-8 xl:py-8">
        <div className="mx-auto w-full max-w-[1440px]">
          <Suspense fallback={null}>
            <AvisoSucursal />
          </Suspense>
        </div>
        <div className="cajas mx-auto w-full max-w-[1440px]">
          <CajasProvider>{children}</CajasProvider>
          <Suspense fallback={null}>
            <AvisoClienteNuevo />
            <AvisoCobro />
          </Suspense>
        </div>
      </main>
    </div>
  );
}

async function BarraNavegacion() {
  const usuario = await requerirUsuario();

  return (
    <>
    <Navegacion
      grupos={gruposNavegacion(usuario)}
      acciones={accesosRapidos(usuario)}
      nombreUsuario={usuario.nombre}
      rolUsuario={ETIQUETAS_ROL[usuario.rol]}
      correoUsuario={presentarAcceso(usuario.correo)}
      sucursal={await datosSucursal(usuario)}
    />
    {puede("registrarCobro", usuario) && rutaPermitida(usuario, "/finanzas/cobros") && <BotonCobroMovil />}
    </>
  );
}

async function AvisoSucursal() {
  const usuario = await requerirUsuario();
  if (usuario.sucursal) return null;
  return <AvisoSucursalRegistro datos={await datosSucursal(usuario)} />;
}

/** Sucursal fija del usuario, o las que puede elegir y la elegida ahora. */
async function datosSucursal(usuario: UsuarioActual): Promise<DatosSucursal> {
  if (usuario.sucursal) return { tipo: "fija", nombre: usuario.sucursal.nombre };
  const supabase = await createClient();
  const { data } = await supabase.from("sucursales").select("id, nombre").eq("activo", true).order("orden");
  const opciones = data ?? [];
  const elegida = sucursalValida((await cookies()).get(COOKIE_SUCURSAL)?.value);
  return { tipo: "eleccion", opciones, actual: opciones.some((o) => o.id === elegida) ? elegida : null };
}

function MarcoProvisional() {
  return (
    <>
      <div className="sticky top-0 z-40 flex h-16 shrink-0 items-center vidrio-barra border-b px-4 sm:px-6 lg:px-8 xl:hidden">
        <span className="font-semibold">ERP interno</span>
      </div>
      <div className="menu-lateral fixed inset-y-0 left-0 hidden w-[var(--ancho-menu)] overflow-hidden vidrio-barra border-r xl:block">
        <div className="flex h-[4.5rem] items-center gap-3 px-5">
          <MarcaIcono className="solo-compacto size-10" />
          <MarcaLogo alto={44} className="solo-amplio" />
        </div>
      </div>
    </>
  );
}

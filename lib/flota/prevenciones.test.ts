import { describe, expect, it } from "vitest";
import { moduloDeRuta, rutaPermitida } from "@/lib/auth/permisos";
import { puede } from "@/lib/auth/roles";
import { validarRegistro } from "@/lib/catalogos/validacion";
import {
  CAMPO_REVISADAS,
  camposCerrarPrevencion,
  camposRevisionFallas,
  faltaConfirmarRevision,
  idsFallas,
  textoFallas,
} from "./prevenciones";

const UUID_A = "11111111-1111-4111-8111-111111111111";
const UUID_B = "22222222-2222-4222-8222-222222222222";

describe("prevenciones de vehículos", () => {
  it("sin fallas pendientes no pide confirmación", () => {
    expect(camposRevisionFallas(0, true)).toEqual([]);
    expect(faltaConfirmarRevision(0, {})).toBeNull();
  });

  it("con fallas pide la casilla y una observación opcional", () => {
    const campos = camposRevisionFallas(2, true);
    expect(campos.map((c) => c.nombre)).toEqual([CAMPO_REVISADAS, "observacion_revision"]);
    expect(campos[0].etiqueta).toContain("conductor");
    expect(campos[0].etiqueta).toContain("2 fallas");
    expect(camposRevisionFallas(1, false)[0].etiqueta).toContain("antes de entregar");
  });

  it("exige marcar la revisión cuando hay fallas", () => {
    expect(faltaConfirmarRevision(1, { [CAMPO_REVISADAS]: false })).toHaveProperty(CAMPO_REVISADAS);
    expect(faltaConfirmarRevision(1, { [CAMPO_REVISADAS]: true })).toBeNull();
  });

  it("acepta solo identificadores válidos y sin repetir", () => {
    expect(idsFallas([UUID_A, UUID_B, UUID_A])).toEqual([UUID_A, UUID_B]);
    expect(idsFallas([])).toEqual([]);
    expect(idsFallas(["x"])).toBeNull();
    expect(idsFallas("x")).toBeNull();
    expect(idsFallas(Array.from({ length: 51 }, () => UUID_A))).toBeNull();
  });

  it("el cierre exige resultado y nota", () => {
    const campos = camposCerrarPrevencion();
    expect(validarRegistro({ campos }, { estado: "resuelta", nota: "" }).ok).toBe(false);
    expect(validarRegistro({ campos }, { estado: "otro", nota: "x" }).ok).toBe(false);
    expect(validarRegistro({ campos }, { estado: "descartada", nota: "Era la radio" }).ok).toBe(true);
  });

  it("registran y cierran administrador y operador; finanzas solo consulta", () => {
    expect(puede("gestionarPrevenciones", "administrador")).toBe(true);
    expect(puede("gestionarPrevenciones", "operador")).toBe(true);
    expect(puede("gestionarPrevenciones", "finanzas")).toBe(false);
    expect(puede("gestionarPrevenciones", { rol: "administrador", denegados: ["gestionarPrevenciones"] })).toBe(false);
  });

  it("es un módulo propio que el desarrollador puede apagar", () => {
    expect(moduloDeRuta("/prevenciones/abc")?.clave).toBe("modulo.prevenciones");
    expect(rutaPermitida({ denegados: ["modulo.prevenciones"] }, "/prevenciones")).toBe(false);
    expect(rutaPermitida({ denegados: ["modulo.prevenciones"] }, "/flota")).toBe(true);
  });

  it("textos en singular y plural", () => {
    expect(textoFallas(1)).toBe("1 falla reportada");
    expect(textoFallas(3)).toBe("3 fallas reportadas");
  });
});

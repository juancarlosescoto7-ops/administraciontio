import { describe, expect, it } from "vitest";
import { puede } from "@/lib/auth/roles";
import { esClavePermiso, funcionActiva } from "@/lib/auth/permisos";
import { importeDescuento, leerDescuento, precioNeto, RETORNO_DESCUENTO, textoDescuento } from "./definiciones";

describe("leerDescuento", () => {
  it("todo vacío es «sin descuento»", () => {
    expect(leerDescuento({ descuento_tipo: null, descuento_valor: null, descuento_motivo: null })).toEqual({ descuento: null });
  });

  it("acepta lempiras y porcentaje con motivo", () => {
    expect(leerDescuento({ descuento_tipo: "monto", descuento_valor: "250.00", descuento_motivo: " Cliente frecuente " })).toEqual({
      descuento: { tipo: "monto", valor: "250.00", motivo: "Cliente frecuente" },
    });
    expect(leerDescuento({ descuento_tipo: "porcentaje", descuento_valor: "12.50", descuento_motivo: "Promoción" }).descuento?.valor).toBe("12.50");
  });

  it("exige tipo, valor mayor que cero y motivo", () => {
    expect(leerDescuento({ descuento_valor: "10.00" }).errores).toMatchObject({
      descuento_tipo: expect.any(String),
      descuento_motivo: expect.any(String),
    });
    expect(leerDescuento({ descuento_tipo: "monto", descuento_valor: "0.00", descuento_motivo: "x" }).errores).toHaveProperty("descuento_valor");
    expect(leerDescuento({ descuento_tipo: "monto", descuento_motivo: "x" }).errores).toHaveProperty("descuento_valor");
  });

  it("el porcentaje no pasa de 100 y los lempiras no superan el precio", () => {
    expect(leerDescuento({ descuento_tipo: "porcentaje", descuento_valor: "100.01", descuento_motivo: "x" }).errores).toHaveProperty("descuento_valor");
    expect(leerDescuento({ descuento_tipo: "porcentaje", descuento_valor: "100.00", descuento_motivo: "x" }).descuento).not.toBeNull();
    expect(leerDescuento({ descuento_tipo: "monto", descuento_valor: "1500.01", descuento_motivo: "x" }, "1500.00").errores).toHaveProperty("descuento_valor");
    expect(leerDescuento({ descuento_tipo: "monto", descuento_valor: "1500.00", descuento_motivo: "x" }, 1500).descuento).not.toBeNull();
  });
});

describe("importe del descuento (como PostgreSQL: 2 decimales)", () => {
  it("lempiras: el valor; porcentaje: sobre la base, redondeado", () => {
    expect(importeDescuento("monto", "250.00", null)).toBe(25000);
    expect(importeDescuento("porcentaje", "10.00", "1000.00")).toBe(10000);
    // 15 % de 333.33 = 49.9995 → 50.00
    expect(importeDescuento("porcentaje", "15.00", "333.33")).toBe(5000);
    // 12.5 % de 99.99 = 12.49875 → 12.50
    expect(importeDescuento("porcentaje", "12.50", 99.99)).toBe(1250);
  });

  it("precio neto: nunca negativo y sin descuento si no hay tipo", () => {
    expect(precioNeto("1000.00", "porcentaje", "10.00")).toBe("900.00");
    expect(precioNeto(300, "monto", 50)).toBe("250.00");
    expect(precioNeto("100.00", "monto", "150.00")).toBe("0.00");
    expect(precioNeto("100.00", null, null)).toBe("100.00");
    expect(precioNeto(null, "monto", "10.00")).toBeNull();
  });

  it("texto del descuento", () => {
    expect(textoDescuento("porcentaje", 12.5)).toBe("12.5 %");
    expect(textoDescuento(null, null)).toBe("Sin descuento");
    expect(textoDescuento("monto", 250)).toMatch(/250\.00/);
  });
});

describe("permiso y retorno", () => {
  it("solo el administrador otorga descuentos y el desarrollador puede apagarlo", () => {
    expect(puede("otorgarDescuentos", "administrador")).toBe(true);
    expect(puede("otorgarDescuentos", "operador")).toBe(false);
    expect(puede("otorgarDescuentos", "finanzas")).toBe(false);
    expect(esClavePermiso("otorgarDescuentos")).toBe(true);
    expect(esClavePermiso("modulo.descuentos")).toBe(true);
    const admin = { rol: "administrador" as const, denegados: ["otorgarDescuentos"] };
    expect(puede("otorgarDescuentos", admin)).toBe(false);
    expect(funcionActiva({ denegados: ["modulo.descuentos"] }, "otorgarDescuentos")).toBe(false);
  });

  it("solo vuelve a fichas conocidas", () => {
    expect(RETORNO_DESCUENTO.test("/finanzas/cargos/0b8f3c2e-1d2a-4c3b-9e8f-7a6b5c4d3e2f")).toBe(true);
    expect(RETORNO_DESCUENTO.test("/membresias/0b8f3c2e-1d2a-4c3b-9e8f-7a6b5c4d3e2f")).toBe(true);
    expect(RETORNO_DESCUENTO.test("https://ejemplo.invalid/membresias/0b8f3c2e-1d2a-4c3b-9e8f-7a6b5c4d3e2f")).toBe(false);
    expect(RETORNO_DESCUENTO.test("/finanzas/gastos/0b8f3c2e-1d2a-4c3b-9e8f-7a6b5c4d3e2f")).toBe(false);
  });
});

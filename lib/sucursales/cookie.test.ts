import { describe, expect, it } from "vitest";
import { sucursalValida } from "./cookie";

describe("cookie de sucursal", () => {
  it("acepta solo un identificador válido; lo demás equivale a todas", () => {
    expect(sucursalValida("5c1e0a01-7a1a-4a5a-9a1a-0123456789ab")).toBe("5c1e0a01-7a1a-4a5a-9a1a-0123456789ab");
    expect(sucursalValida("")).toBeNull();
    expect(sucursalValida(undefined)).toBeNull();
    expect(sucursalValida("talanga")).toBeNull();
    expect(sucursalValida("5c1e0a01-7a1a-4a5a-9a1a-0123456789ab'; drop table x;--")).toBeNull();
  });
});

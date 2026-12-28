import { describe, expect, it } from "vitest";
import { COLOR_MODE_SCRIPT, isAppPath, modeForPath, resolveMode } from "./color-mode";

describe("color mode", () => {
  it("the saved choice wins over the phone's setting", () => {
    expect(resolveMode("dark", false)).toBe("dark");
    expect(resolveMode("light", true)).toBe("light");
  });
  it("with no choice, follows the phone", () => {
    expect(resolveMode(null, true)).toBe("dark");
    expect(resolveMode(null, false)).toBe("light");
    expect(resolveMode("algo", true)).toBe("dark");
  });
  it("dark only in the signed-in areas", () => {
    for (const p of ["/contratante", "/contratante/vagas/1", "/portaria/abc", "/admin", "/profissional", "/vendedor", "/socio", "/inicio"]) {
      expect(isAppPath(p)).toBe(true);
      expect(modeForPath(p, "dark")).toBe("dark");
    }
    for (const p of ["/", "/vagas", "/excluir-conta", "/convite-vendedor/x", "/administrador", "/contratantes"]) {
      expect(isAppPath(p)).toBe(false);
      expect(modeForPath(p, "dark")).toBe("light");
    }
  });
  it("the first-paint script uses the same paths and key", () => {
    expect(COLOR_MODE_SCRIPT).toContain("gj-color-mode");
    expect(COLOR_MODE_SCRIPT).toContain("portaria");
    expect(() => new Function(COLOR_MODE_SCRIPT)).not.toThrow();
  });
});

import { describe, expect, it } from "vitest";
import { claimModuleReload, isModuleLoadError } from "./module-recovery";

describe("recuperação de páginas", () => {
  it("reconhece falhas de módulos nos diferentes navegadores, não erros de conta", () => {
    for (const message of ["Importing a module script failed.", "Failed to fetch dynamically imported module: /assets/auth.js", "error loading dynamically imported module", "Loading chunk 12 failed."]) {
      expect(isModuleLoadError(new TypeError(message))).toBe(true);
    }
    expect(isModuleLoadError(new Error("E-mail ou senha incorretos"))).toBe(false);
    expect(isModuleLoadError(undefined)).toBe(false);
  });

  it("permite só uma recarga automática por minuto, inclusive depois de recarregar", () => {
    const values = new Map<string, string>();
    const storage = { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); } };
    expect(claimModuleReload(storage, 100_000)).toBe(true);
    expect(claimModuleReload(storage, 100_001)).toBe(false);
    expect(claimModuleReload(storage, 159_999)).toBe(false);
    expect(claimModuleReload(storage, 160_000)).toBe(true);
  });

  it("não recarrega automaticamente quando não consegue guardar o limite", () => {
    const storage = { getItem: () => { throw new Error("storage blocked"); }, setItem: () => {} };
    expect(claimModuleReload(storage, 100_000)).toBe(false);
  });
});
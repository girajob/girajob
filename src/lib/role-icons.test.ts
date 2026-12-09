import { describe, expect, it } from "vitest";
import { roleIconKey } from "./role-icons";

describe("role icons", () => {
  it("picks the picture from the name", () => {
    expect(roleIconKey("Garçom")).toBe("garcom");
    expect(roleIconKey("GARÇONETE")).toBe("garcom");
    expect(roleIconKey("Caixa")).toBe("caixa");
    expect(roleIconKey("Segurança")).toBe("seguranca");
    expect(roleIconKey("Bartender")).toBe("bar");
    expect(roleIconKey("Auxiliar de cozinha")).toBe("cozinha");
    expect(roleIconKey("Faxineiro")).toBe("limpeza");
    expect(roleIconKey("Recepcionista")).toBe("recepcao");
    expect(roleIconKey("Manobrista")).toBe("manobrista");
    expect(roleIconKey("Barista")).toBe("cafe");
    expect(roleIconKey("Operador de caixa")).toBe("caixa");
    expect(roleIconKey("DJ")).toBe("som");
    expect(roleIconKey("Brigadista")).toBe("saude");
    expect(roleIconKey("Qualquer coisa")).toBe("outro");
    expect(roleIconKey(null)).toBe("outro");
  });
});

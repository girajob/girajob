import { describe, expect, it } from "vitest";
import { companyGuide, workerGuide } from "./how-it-works";

describe("como funciona", () => {
  it("o trabalhador vê do cadastro à avaliação, com a janela de entrada", () => {
    const g = workerGuide(3);
    expect(g.steps.map((s) => s.icon)).toEqual(["user", "search", "send", "badge", "bell", "qr", "logout", "wallet", "star"]);
    expect(g.steps.find((s) => s.icon === "qr")?.text).toContain("3 horas antes");
    expect(workerGuide(1).steps.find((s) => s.icon === "qr")?.text).toContain("1 hora antes");
  });
  it("a empresa vê publicação, portaria e pagamento", () => {
    const g = companyGuide(2);
    expect(g.steps.map((s) => s.title)).toContain("Portaria: entrada e saída");
    expect(g.steps.find((s) => s.icon === "door")?.text).toContain("2 horas antes");
    expect(g.steps.some((s) => s.icon === "receipt")).toBe(true);
  });
});

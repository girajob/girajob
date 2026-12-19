import { describe, expect, it } from "vitest";
import { firstSteps, guideVisible, stepsProgress, type FirstStepsData } from "./first-steps";

const base: FirstStepsData = { approval: "pendente", plan: false, job_id: null, job_state: "nenhuma", hired: false, entered: false, paid: false, reviewed: false };

describe("first event guide", () => {
  it("empresa nova: tudo por fazer, próximo é o cadastro", () => {
    const p = stepsProgress(firstSteps(base));
    expect(p.done).toBe(0);
    expect(p.next?.key).toBe("cadastro");
    expect(firstSteps(base)[2]?.action?.label).toBe("Criar vaga");
  });
  it("vaga em análise aparece esperando, com link para a vaga", () => {
    const s = firstSteps({ ...base, approval: "aprovada", plan: true, job_id: "j1", job_state: "em_analise" });
    expect(s[2]?.waiting).toBe("Em análise");
    expect(s[2]?.action?.link.params).toEqual({ id: "j1" });
    expect(stepsProgress(s).next?.key).toBe("vaga");
  });
  it("pago sem avaliar ainda não termina; pago e avaliado termina", () => {
    const d = { ...base, approval: "aprovada", plan: true, job_id: "j1", job_state: "publicada" as const, hired: true, entered: true, paid: true };
    expect(firstSteps(d)[5]?.action?.label).toBe("Avaliar equipe");
    expect(stepsProgress(firstSteps(d)).finished).toBe(false);
    expect(stepsProgress(firstSteps({ ...d, reviewed: true })).finished).toBe(true);
  });
});

describe("guide visibility", () => {
  it("antiga vê até tocar em Entendi; nova até terminar ou fechar", () => {
    expect(guideVisible({ ...base, mode: "antigo" }, true)).toBe(true);
    expect(guideVisible({ ...base, mode: "antigo", dismissed: true }, false)).toBe(false);
    expect(guideVisible({ ...base, mode: "novo" }, false)).toBe(true);
    expect(guideVisible({ ...base, mode: "novo" }, true)).toBe(false);
    expect(guideVisible({ ...base, mode: "novo", dismissed: true }, false)).toBe(false);
  });
});

describe("plan step", () => {
  it("plano escolhido sem pagar fica pendente com Pagar agora", () => {
    const s = firstSteps({ ...base, approval: "aprovada", plan: true, plan_paid: false });
    expect(s[1]?.done).toBe(false);
    expect(s[1]?.action?.label).toBe("Pagar agora");
    expect(firstSteps({ ...base, approval: "aprovada", plan: true, plan_paid: true })[1]?.done).toBe(true);
  });
});

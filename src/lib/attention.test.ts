import { describe, expect, it } from "vitest";
import { attentionItems } from "./attention";

describe("company attention", () => {
  it("orders by urgency and links to the single job", () => {
    const items = attentionItems([
      { key: "em_analise", total: 2, jobs: 2, job_id: "j1", amount: null },
      { key: "atrasados", total: 1, jobs: 1, job_id: "j9", amount: null },
      { key: "candidatos_novos", total: 3, jobs: 1, job_id: "j2", amount: null },
      { key: "desconhecido", total: 1, jobs: 1, job_id: null, amount: null },
    ]);
    expect(items.map((i) => i.key)).toEqual(["atrasados", "candidatos_novos", "em_analise"]);
    expect(items[0]).toMatchObject({ tone: "urgent", title: "1 pessoa confirmada ainda não entrou", link: { to: "/contratante/vagas/$id/checkin", params: { id: "j9" } } });
    expect(items[1]!.link).toEqual({ to: "/contratante/vagas/$id", params: { id: "j2" } });
    expect(items[2]).toMatchObject({ title: "2 vagas em análise pela GiraJob (até 12 h)", link: { to: "/contratante/vagas" } });
  });
  it("writes money and plural forms", () => {
    const [open, pay] = attentionItems([
      { key: "a_pagar", total: 4, jobs: 2, job_id: "j", amount: 480 },
      { key: "vagas_sobrando", total: 1, jobs: 1, job_id: "j", amount: 1 },
    ]);
    expect(pay!.title).toMatch(/^4 pessoas de eventos encerrados sem pagamento marcado · R\$\s?480,00$/);
    expect(open!.title).toBe("1 posição ainda aberta em 1 evento dos próximos 3 dias");
  });
});

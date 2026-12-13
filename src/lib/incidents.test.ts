import { describe, expect, it } from "vitest";
import { incidentNext, liveSeal, replyLeft } from "./incidents";

const now = new Date("2026-12-08T23:00:00Z");
describe("replyLeft", () => {
  it("counts hours and minutes", () => {
    expect(replyLeft("2026-12-09T04:30:00Z", now)).toBe("faltam 5 h");
    expect(replyLeft("2026-12-08T23:20:00Z", now)).toBe("faltam 20 min");
  });
  it("still lets a late answer in", () => {
    expect(replyLeft("2026-12-08T22:00:00Z", now)).toMatch(/ainda dá/);
    expect(replyLeft(null, now)).toBeNull();
  });
});
describe("liveSeal", () => {
  const base = { hired: 4, checked_in: 4, late: 0, open_incidents: 0, starts_at: "2026-12-08T21:00:00Z" };
  it("prefers incident over lateness", () => {
    expect(liveSeal({ ...base, late: 2, open_incidents: 1 }, now)).toEqual({ label: "Ocorrência", tone: "bad" });
    expect(liveSeal({ ...base, late: 2 }, now)).toEqual({ label: "2 atrasados", tone: "warn" });
    expect(liveSeal(base, now).label).toBe("Normal");
  });
  it("shows the start time in São Paulo for events not started", () => {
    expect(liveSeal({ ...base, starts_at: "2026-12-09T00:00:00Z" }, now)).toEqual({ label: "Começa às 21h", tone: "soon" });
  });
});

describe("de quem é a vez na ocorrência", () => {
  const now = new Date("2026-12-13T21:00:00Z");
  const base = { kind: "ocorrencia", status: "aguarda_resposta", mine: true, other_name: "PAULO CAIXA", reply: null, reply_deadline: "2026-12-14T21:04:00Z" };
  it("empresa vê quem precisa responder e até quando", () => {
    expect(incidentNext(base, now)).toMatch(/^Aguardando a resposta de PAULO CAIXA, até .*14\/12.*GiraJob decide\.$/);
  });
  it("prazo acabou, respondeu, decidida, elogio", () => {
    expect(incidentNext({ ...base, reply_deadline: "2026-12-13T20:00:00Z" }, now)).toContain("prazo de resposta de PAULO CAIXA acabou");
    expect(incidentNext({ ...base, reply: "Passei mal", status: "aberta" }, now)).toBe("PAULO CAIXA respondeu. Agora a equipe GiraJob analisa e decide.");
    expect(incidentNext({ ...base, status: "resolvida" }, now)).toBeNull();
    expect(incidentNext({ ...base, kind: "elogio" }, now)).toBeNull();
  });
  it("profissional depois de responder", () => {
    expect(incidentNext({ ...base, mine: false, reply: "Passei mal" }, now)).toBe("Sua resposta foi enviada. A equipe GiraJob analisa e decide.");
  });
});

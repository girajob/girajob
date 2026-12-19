import { describe, expect, it } from "vitest";
import { countByFilter, dayGroups, filterRegs, regLabel, type RecentReg } from "./recent-regs";

const r = (over: Partial<RecentReg>): RecentReg => ({ kind: "profile", id: Math.random().toString(), name: "Ana", account_type: "professional", city: "Macapá", state: "AP", created_at: "2026-12-19T19:00:00Z", ...over });

describe("recent registrations", () => {
  const rows = [r({ name: "Karllen Anny" }), r({ name: "Bar do Zé", kind: "company", account_type: null, city: "Belo Horizonte", state: "MG" }), r({ name: "Sem Tipo", account_type: null })];
  it("busca sem acento e por cidade", () => {
    expect(filterRegs(rows, "todos", "karllen").length).toBe(1);
    expect(filterRegs(rows, "todos", "macapa").length).toBe(2);
    expect(filterRegs(rows, "todos", "belo mg").length).toBe(1);
  });
  it("filtra por tipo e conta", () => {
    expect(filterRegs(rows, "empresas", "").map((x) => x.name)).toEqual(["Bar do Zé"]);
    expect(countByFilter(rows)).toEqual({ todos: 3, profissionais: 1, empresas: 1, sem_tipo: 1 });
    expect(regLabel(rows[2]!)).toBe("Sem tipo");
  });
  it("agrupa por dia em São Paulo", () => {
    const now = new Date("2026-12-19T20:00:00Z");
    const g = dayGroups([r({ created_at: "2026-12-19T12:00:00Z" }), r({ created_at: "2026-12-19T02:00:00Z" }), r({ created_at: "2026-12-17T15:00:00Z" })], now);
    expect(g.map((x) => [x.label, x.rows.length])).toEqual([["Hoje", 1], ["Ontem", 1], [g[2]!.label, 1]]);
    expect(g[2]!.label).toContain("17/12");
  });
});

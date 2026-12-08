import { describe, expect, it, vi } from "vitest";
import { filterCandidates, hireApplicant, roleIsFull, rolesForProfile } from "./role-candidates";

describe("seleção por cargo", () => {
  it("prioriza somente as categorias do perfil", () => {
    const roles = [{ id: "security", category_id: "security" }, { id: "waiter", category_id: "waiter" }, { id: "general", category_id: null }];
    expect(rolesForProfile(roles, ["security"])).toEqual({ recommended: [roles[0]], others: [roles[1], roles[2]] });
  });
  it("novos inclui somente candidaturas enviadas", () => {
    expect(filterCandidates([{ status: "applied", recent_no_show: false }, { status: "approved", recent_no_show: false }], "new")).toHaveLength(1);
  });
  it("sem faltas exclui faltas recentes e histórico desconhecido", () => {
    expect(filterCandidates([{ status: "applied", recent_no_show: true }, { status: "applied", recent_no_show: false }, { status: "applied", recent_no_show: null }], "reliable")).toEqual([{ status: "applied", recent_no_show: false }]);
  });
  it("cargo com 6 preenchidas de 6 não permite nova contratação", () => {
    expect(roleIsFull(3, 6)).toBe(false);
    expect(roleIsFull(6, 6)).toBe(true);
  });
  it("Contratar aprova antes de chamar a contratação existente", async () => {
    const calls: string[] = [];
    await hireApplicant("app", "applied", async () => { calls.push("approve"); }, async () => { calls.push("hire"); });
    expect(calls).toEqual(["approve", "hire"]);
  });
  it("não contrata se a aprovação falhar", async () => {
    const hire = vi.fn();
    await expect(hireApplicant("app", "applied", async () => { throw new Error("Sem permissão"); }, hire)).rejects.toThrow("Sem permissão");
    expect(hire).not.toHaveBeenCalled();
  });
});
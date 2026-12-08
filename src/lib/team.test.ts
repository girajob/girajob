import { describe, expect, it } from "vitest";
import { allRoles, eventDay, filterByRole, invitedFirst, matchTeamRoles, personRoles, reviewWindow } from "./team";

const end = "2026-12-01T03:00:00Z";
describe("prazo da avaliação", () => {
  it("abre no fim do evento e fecha 7 dias depois", () => {
    expect(reviewWindow(end, new Date("2026-12-01T02:59:00Z"))).toBe("early");
    expect(reviewWindow(end, new Date("2026-12-01T03:00:00Z"))).toBe("open");
    expect(reviewWindow(end, new Date("2026-12-08T03:00:00Z"))).toBe("open");
    expect(reviewWindow(end, new Date("2026-12-08T03:00:01Z"))).toBe("closed");
  });
});

describe("minha equipe", () => {
  const ana = { roles: ["Garçom"], teams: [{ team_id: "t", name: "Bar", role_label: "garçom " }, { team_id: "u", name: "Caixa", role_label: "Caixa" }] };
  const bia = { roles: ["Segurança"], teams: [] };
  it("junta cargos do perfil e das equipes sem repetir", () => {
    expect(personRoles(ana)).toEqual(["Garçom", "Caixa"]);
    expect(allRoles([ana, bia])).toEqual(["Caixa", "Garçom", "Segurança"]);
  });
  it("filtra por cargo", () => {
    expect(filterByRole([ana, bia], "caixa")).toEqual([ana]);
    expect(filterByRole([ana, bia], "")).toHaveLength(2);
  });
  it("usa o dia do evento em São Paulo", () => {
    expect(eventDay("2026-12-11T01:30:00Z")).toBe("2026-12-10");
  });
  it("convidados ficam no topo, na mesma ordem", () => {
    expect(invitedFirst([{ id: 1 }, { id: 2, invited: true }, { id: 3 }, { id: 4, invited: true }]).map((r) => r.id)).toEqual([2, 4, 1, 3]);
  });
  it("cada pessoa da equipe vai para o cargo de mesmo nome; quem não tem cargo volta na lista", () => {
    const roles = [{ id: "r1", label: "Garçom" }, { id: "r2", label: "Caixa" }];
    const members = [{ id: "a", role_label: " garçom" }, { id: "b", role_label: "CAIXA" }, { id: "c", role_label: "Segurança" }];
    const { matched, withoutRole } = matchTeamRoles(members, roles);
    expect(matched.map((m) => [m.id, m.job_role_id])).toEqual([["a", "r1"], ["b", "r2"]]);
    expect(withoutRole.map((m) => m.id)).toEqual(["c"]);
  });
});

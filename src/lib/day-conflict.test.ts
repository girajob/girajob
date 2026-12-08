import { describe, expect, it } from "vitest";
import { conflictSummary, findDayConflict, isLateCancellation, parseDayConflict, saoPauloDay } from "./day-conflict";

const app = (id: string, status: string, starts_at: string, role: string | null = null) => ({
  id, job_id: `job-${id}`, status,
  job_roles: role ? { label: role, entry_time: "10:00:00" } : null,
  jobs: { title: `Evento ${id}`, starts_at, companies: { name: "Bar do Zé" } },
});

describe("uma vaga por dia", () => {
  it("conta o dia no fuso de São Paulo", () => {
    // 01:30 UTC do dia 11 ainda é 22:30 do dia 10 em São Paulo.
    expect(saoPauloDay("2027-03-11T01:30:00Z")).toBe("2027-03-10");
  });
  it("acha a vaga ativa do mesmo dia, inclusive de outra empresa", () => {
    const c = findDayConflict([app("a", "applied", "2027-03-10T16:00:00Z", "Garçom")], "2027-03-11T01:30:00Z");
    expect(c?.application_id).toBe("a");
    expect(c?.starts_at).toBe("2027-03-10T13:00:00.000Z"); // entrada 10:00 em São Paulo
  });
  it("ignora outro dia e candidaturas retiradas ou recusadas", () => {
    const apps = [app("a", "withdrawn", "2027-03-10T16:00:00Z"), app("b", "rejected", "2027-03-10T16:00:00Z"), app("c", "applied", "2027-03-11T16:00:00Z")];
    expect(findDayConflict(apps, "2027-03-10T20:00:00Z")).toBeNull();
  });
  it("lê a vaga devolvida pelo servidor na recusa", () => {
    const details = JSON.stringify({ application_id: "x", job_id: "j", job_title: "Festa", company_name: "Bar do Zé", role_label: "Caixa", starts_at: "2027-03-10T16:00:00Z", status: "hired" });
    const c = parseDayConflict({ message: "ja_tem_vaga_no_dia", details });
    expect(c && conflictSummary(c, "13:00")).toBe("Caixa no Festa, Bar do Zé, 13:00");
    expect(parseDayConflict({ message: "Outro erro", details })).toBeNull();
  });
  it("cancelar contratação com menos de 24 h é cancelamento tardio", () => {
    const now = new Date("2027-03-10T00:00:00Z");
    expect(isLateCancellation({ status: "hired", starts_at: "2027-03-10T23:00:00Z" }, now)).toBe(true);
    expect(isLateCancellation({ status: "hired", starts_at: "2027-03-11T01:00:00Z" }, now)).toBe(false);
    expect(isLateCancellation({ status: "applied", starts_at: "2027-03-10T23:00:00Z" }, now)).toBe(false);
  });
});

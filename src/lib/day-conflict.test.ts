import { describe, expect, it } from "vitest";
import { conflictSummary, findDayConflict, isLateCancellation, parseDayConflict, saoPauloDay } from "./day-conflict";

const app = (id: string, status: string, starts_at: string, role: string | null = null, ends_at?: string) => ({
  id, job_id: `job-${id}`, status,
  job_roles: role ? { label: role, entry_time: "10:00:00" } : null,
  jobs: { title: `Evento ${id}`, starts_at, ends_at: ends_at ?? new Date(new Date(starts_at).getTime() + 10 * 3600_000).toISOString(), status: "published", companies: { name: "Bar do Zé" } },
});
const NOW = new Date("2027-03-01T00:00:00Z");

describe("horários que não se cruzam", () => {
  it("conta o dia no fuso de São Paulo", () => {
    // 01:30 UTC do dia 11 ainda é 22:30 do dia 10 em São Paulo.
    expect(saoPauloDay("2027-03-11T01:30:00Z")).toBe("2027-03-10");
  });
  it("acha a vaga ativa cujo horário cruza, inclusive de outra empresa", () => {
    const c = findDayConflict([app("a", "applied", "2027-03-10T16:00:00Z", "Garçom")], "2027-03-11T01:30:00Z", "2027-03-11T05:00:00Z", NOW);
    expect(c?.application_id).toBe("a");
    expect(c?.starts_at).toBe("2027-03-10T13:00:00.000Z"); // entrada 10:00 em São Paulo
  });
  it("ignora outro dia e candidaturas retiradas ou recusadas", () => {
    const apps = [app("a", "withdrawn", "2027-03-10T16:00:00Z"), app("b", "rejected", "2027-03-10T16:00:00Z"), app("c", "applied", "2027-03-11T16:00:00Z")];
    expect(findDayConflict(apps, "2027-03-10T20:00:00Z", "2027-03-10T23:00:00Z", NOW)).toBeNull();
  });
  it("libera o mesmo dia com 1 hora de folga: 18h–20h e 22h–04h", () => {
    const praia = app("p", "hired", "2027-03-10T21:00:00Z", null, "2027-03-10T23:00:00Z");
    expect(findDayConflict([praia], "2027-03-11T01:00:00Z", "2027-03-11T07:00:00Z", NOW)).toBeNull();
    expect(findDayConflict([praia], "2027-03-10T23:30:00Z", "2027-03-11T03:00:00Z", NOW)?.application_id).toBe("p");
  });
  it("candidatura não aprovada em vaga encerrada não trava", () => {
    const fechada = { ...app("f", "applied", "2027-03-10T21:00:00Z"), jobs: { ...app("f", "applied", "2027-03-10T21:00:00Z").jobs, status: "closed" } };
    expect(findDayConflict([fechada], "2027-03-10T22:00:00Z", "2027-03-11T02:00:00Z", NOW)).toBeNull();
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
  it("quem já saiu fica livre a partir da saída", () => {
    const praia = { ...app("p", "hired", "2027-03-10T21:00:00Z", null, "2027-03-11T02:00:00Z"), bookings: [{ status: "confirmed", checked_out_at: "2027-03-10T22:00:00Z" }] };
    expect(findDayConflict([praia], "2027-03-10T23:30:00Z", "2027-03-11T03:00:00Z", NOW)).toBeNull();
  });
});

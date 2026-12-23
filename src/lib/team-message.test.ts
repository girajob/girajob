import { describe, expect, it } from "vitest";
import { audience, pickerList, readLine, rpcTarget, sectors, summary, type Recipient } from "./team-message";

const r = (id: string, name: string, role: string | null, label: string | null, inAt: string | null = null, outAt: string | null = null): Recipient => ({
  booking_id: id, professional_id: `p${id}`, full_name: name, avatar_url: null, role_id: role, role_label: label,
  arrived_at: null, checked_in_at: inAt, checked_out_at: outAt,
});
const rows = [
  r("1", "Ana Caixa", "c", "Caixa", "2026-12-23T18:00:00Z"),
  r("2", "Beto Garçom", "g", "Garçom"),
  r("3", "Célia Garçom", "g", "Garçom", "2026-12-23T18:00:00Z", "2026-12-23T23:00:00Z"),
];

describe("team message audience", () => {
  it("counts sectors", () => {
    expect(sectors(rows)).toEqual([{ id: "c", label: "Caixa", count: 1 }, { id: "g", label: "Garçom", count: 2 }]);
  });
  it("filters by status, sector and people", () => {
    expect(audience(rows, { mode: "situacao", status: "no_evento", roles: [], picked: [] }).map((x) => x.booking_id)).toEqual(["1"]);
    expect(audience(rows, { mode: "situacao", status: "nao_entraram", roles: [], picked: [] }).map((x) => x.booking_id)).toEqual(["2"]);
    expect(audience(rows, { mode: "setor", status: "todos", roles: ["g"], picked: [] }).length).toBe(2);
    expect(audience(rows, { mode: "pessoas", status: "todos", roles: ["g"], picked: ["1"] }).map((x) => x.booking_id)).toEqual(["1"]);
  });
  it("searches ignoring accents", () => {
    expect(pickerList(rows, [], "celia").map((x) => x.booking_id)).toEqual(["3"]);
    expect(pickerList(rows, ["g"], "").length).toBe(2);
    expect(pickerList(rows, [], "garcom").length).toBe(2);
  });
  it("builds the RPC target and the summary", () => {
    expect(rpcTarget({ mode: "setor", status: "todos", roles: ["g"], picked: [] })).toEqual({ _target: "todos", _roles: ["g"] });
    expect(rpcTarget({ mode: "pessoas", status: "todos", roles: [], picked: ["2"] })).toEqual({ _target: "pessoas", _bookings: ["2"] });
    expect(summary(rows, { mode: "setor", status: "todos", roles: ["g"], picked: [] })).toBe("Vai para 2 pessoas · Garçom");
    expect(summary(rows, { mode: "pessoas", status: "todos", roles: [], picked: ["2"] })).toBe("Vai para Beto Garçom");
    expect(summary(rows, { mode: "pessoas", status: "todos", roles: [], picked: [] })).toBe("Ninguém recebe com essa escolha");
  });
  it("writes the read line", () => {
    expect(readLine({ seen: 8, read: 5, going: 2, cant: 1, answered: 0 })).toBe("5 de 8 leram · 2 vão / cientes · 1 não consegue");
    expect(readLine({ seen: 1, read: 1, going: 0, cant: 0, answered: 0 })).toBe("1 de 1 leu");
  });
});

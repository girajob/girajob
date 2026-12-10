import { describe, expect, it } from "vitest";
import { arrivedLateBy, boardCounts, boardHint, farMessage, fmtMeters, proCheckinState, readCheckinProblem, problemText, whereLabel, workedLabel } from "./checkin";

const start = "2026-12-10T21:00:00.000Z"; // 18:00 in São Paulo
const booking = { status: "confirmed", starts_at: start, ends_at: "2026-12-11T03:00:00.000Z", checked_in_at: null, checked_out_at: null };
const at = (iso: string) => new Date(iso);

describe("check-in do profissional", () => {
  it("mostra a distância como as pessoas falam", () => {
    expect(fmtMeters(45)).toBe("45 m");
    expect(fmtMeters(1200)).toBe("1,2 km");
    expect(farMessage(1200, 200)).toBe("Você está a 1,2 km. Chegue a menos de 200 m.");
  });
  it("abre o Cheguei 3 horas antes do horário de chegada", () => {
    expect(proCheckinState(booking, at("2026-12-10T17:59:00.000Z"))).toBe("soon");
    expect(proCheckinState(booking, at("2026-12-10T18:00:00.000Z"))).toBe("open");
    expect(proCheckinState(booking, at("2026-12-09T20:30:00.000Z"))).toBe("hidden");
    expect(proCheckinState(booking, at("2026-12-11T03:01:00.000Z"))).toBe("hidden");
    expect(proCheckinState({ ...booking, status: "cancelled" }, at("2026-12-10T20:30:00.000Z"))).toBe("hidden");
  });
  it("depois do Cheguei espera a portaria validar a entrada", () => {
    const arrived = { ...booking, arrived_at: "2026-12-10T20:40:00.000Z" };
    expect(proCheckinState(arrived, at("2026-12-10T20:45:00.000Z"))).toBe("arrived");
    expect(proCheckinState({ ...arrived, checked_in_at: "2026-12-10T20:50:00.000Z" }, at("2026-12-10T20:55:00.000Z"))).toBe("inside");
  });
  it("conta o atraso pela chegada, não pela fila da portaria", () => {
    expect(arrivedLateBy({ status: "chegou", starts_at: start, arrived_at: "2026-12-10T21:05:00.000Z", checked_in_at: "2026-12-10T21:40:00.000Z" })).toBeNull();
    expect(arrivedLateBy({ status: "na_porta", starts_at: start, arrived_at: "2026-12-10T21:30:00.000Z" })).toBe(30);
  });
  it("depois da entrada oferece a saída, e depois da saída mostra as horas", () => {
    const inside = { ...booking, checked_in_at: "2026-12-10T20:50:00.000Z" };
    expect(proCheckinState(inside, at("2026-12-11T04:00:00.000Z"))).toBe("inside");
    expect(proCheckinState({ ...inside, checked_out_at: "2026-12-11T03:00:00.000Z" })).toBe("left");
    expect(workedLabel("2026-12-10T20:50:00.000Z", "2026-12-11T03:00:00.000Z")).toBe("6 h 10 min");
    expect(workedLabel("2026-12-10T20:00:00.000Z", "2026-12-10T20:45:00.000Z")).toBe("45 min");
  });
  it("traduz a recusa do servidor", () => {
    const far = readCheckinProblem({ message: "fora_da_area", details: '{"distance_m":1200,"radius_m":200}' });
    expect(far).toEqual({ code: "fora_da_area", distance_m: 1200, radius_m: 200 });
    expect(problemText(far)).toBe("Você está a 1,2 km. Chegue a menos de 200 m.");
    expect(problemText(readCheckinProblem({ message: "sem_ponto" }))).toContain("portaria");
  });
});

describe("tela de check-in da empresa", () => {
  it("conta por situação", () => {
    const s0 = "2026-12-10T21:00:00.000Z";
    const rows = [
      { status: "chegou", starts_at: s0, checked_in_at: "2026-12-10T20:55:00.000Z", checked_out_at: null },
      { status: "chegou", starts_at: s0, checked_in_at: "2026-12-10T21:30:00.000Z", checked_out_at: null },
      { status: "atrasado", starts_at: s0, checked_in_at: null, checked_out_at: null },
      { status: "a_caminho", starts_at: s0, checked_in_at: null, checked_out_at: null },
      { status: "saiu", starts_at: s0, checked_in_at: "2026-12-10T21:10:00.000Z", checked_out_at: "2026-12-11T02:00:00.000Z" },
    ];
    const c = boardCounts(rows);
    expect(c).toMatchObject({ chegou: 3, a_caminho: 1, atrasado: 2, saiu: 1, inside: 2, missingLate: 1, arrivedLate: 1 });
    expect(boardHint("chegou", c)).toBe("2 no evento agora");
    expect(boardHint("atrasado", c)).toBe("1 sem chegar · 1 chegaram atrasados");
    expect(boardHint("saiu", c)).toBe("faltam 2 sair");
    expect(arrivedLateBy(rows[1]!)).toBe(30);
    expect(arrivedLateBy(rows[4]!)).toBeNull();
    // at the end everyone who entered has left
    const end = boardCounts([{ ...rows[4]! }, { ...rows[0]!, status: "saiu", checked_out_at: "2026-12-11T02:00:00.000Z" }]);
    expect([end.chegou, end.saiu, boardHint("saiu", end)]).toEqual([2, 2, "todos que entraram saíram"]);
  });
  it("coluna Onde", () => {
    expect(whereLabel({ in_method: "celular", in_distance_m: 45, in_document: null })).toBe("Celular · 45 m");
    expect(whereLabel({ in_method: "qr", in_distance_m: null, in_document: null })).toBe("QR");
    expect(whereLabel({ in_method: "portaria", in_distance_m: null, in_document: "CNH" })).toBe("Portaria · CNH conferida");
    expect(whereLabel({ in_method: null, in_distance_m: null, in_document: null })).toBe("—");
  });
});

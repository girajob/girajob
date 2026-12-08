import { describe, expect, it } from "vitest";
import { boardCounts, farMessage, fmtMeters, proCheckinState, readCheckinProblem, problemText, whereLabel, workedLabel } from "./checkin";

const start = "2026-12-10T21:00:00.000Z"; // 18:00 in São Paulo
const booking = { status: "confirmed", starts_at: start, ends_at: "2026-12-11T03:00:00.000Z", checked_in_at: null, checked_out_at: null };
const at = (iso: string) => new Date(iso);

describe("check-in do profissional", () => {
  it("mostra a distância como as pessoas falam", () => {
    expect(fmtMeters(45)).toBe("45 m");
    expect(fmtMeters(1200)).toBe("1,2 km");
    expect(farMessage(1200, 200)).toBe("Você está a 1,2 km. Chegue a menos de 200 m.");
  });
  it("abre o botão 60 minutos antes do horário do cargo", () => {
    expect(proCheckinState(booking, at("2026-12-10T19:59:00.000Z"))).toBe("soon");
    expect(proCheckinState(booking, at("2026-12-10T20:00:00.000Z"))).toBe("open");
    expect(proCheckinState(booking, at("2026-12-09T20:30:00.000Z"))).toBe("hidden");
    expect(proCheckinState(booking, at("2026-12-11T03:01:00.000Z"))).toBe("hidden");
    expect(proCheckinState({ ...booking, status: "cancelled" }, at("2026-12-10T20:30:00.000Z"))).toBe("hidden");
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
    expect(boardCounts([{ status: "chegou" }, { status: "chegou" }, { status: "atrasado" }, { status: "saiu" }])).toEqual({ chegou: 2, a_caminho: 0, atrasado: 1, saiu: 1 });
  });
  it("coluna Onde", () => {
    expect(whereLabel({ in_method: "celular", in_distance_m: 45, in_document: null })).toBe("Celular · 45 m");
    expect(whereLabel({ in_method: "qr", in_distance_m: null, in_document: null })).toBe("QR");
    expect(whereLabel({ in_method: "portaria", in_distance_m: null, in_document: "CNH" })).toBe("Portaria · CNH conferida");
    expect(whereLabel({ in_method: null, in_distance_m: null, in_document: null })).toBe("—");
  });
});

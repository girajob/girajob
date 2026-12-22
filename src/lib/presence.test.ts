import { describe, expect, it } from "vitest";
import { canConfirmNow, confirmBadge, countdown, presenceState, queueOrder, validDeadline } from "@/lib/presence";

const now = new Date("2027-03-19T12:00:00.000Z");
const base = { status: "confirmed", confirmed_at: null, confirm_deadline: null };

describe("confirmação na véspera", () => {
  it("só pede resposta entre a abertura e o prazo", () => {
    expect(presenceState(base, now)).toBe("not_asked");
    expect(presenceState({ ...base, confirm_deadline: "2027-03-19T18:00:00.000Z" }, now)).toBe("awaiting");
    expect(presenceState({ ...base, confirm_deadline: "2027-03-19T11:59:00.000Z" }, now)).toBe("expired");
    expect(presenceState({ ...base, confirmed_at: "2027-03-19T10:00:00.000Z", confirm_deadline: "2027-03-19T11:00:00.000Z" }, now)).toBe("confirmed");
    expect(presenceState({ ...base, status: "cancelled", confirm_deadline: "2027-03-19T18:00:00.000Z" }, now)).toBe("inactive");
  });
  it("o selo da agenda mostra a hora do prazo", () => {
    const today = new Date(2027, 2, 19, 9, 0);
    expect(confirmBadge(new Date(2027, 2, 19, 19, 0).toISOString(), today)).toBe("CONFIRME ATÉ 19:00");
    expect(confirmBadge(new Date(2027, 2, 20, 7, 30).toISOString(), today)).toBe("CONFIRME ATÉ 20/03 07:30");
  });
});

describe("lista de reserva", () => {
  it("a contagem regressiva dos 30 minutos chega a zero e não passa disso", () => {
    const t = Date.parse("2027-03-19T12:00:00.000Z");
    expect(countdown("2027-03-19T12:30:00.000Z", t)).toEqual({ seconds: 1800, expired: false, label: "30:00" });
    expect(countdown("2027-03-19T12:00:59.000Z", t).label).toBe("00:59");
    expect(countdown("2027-03-19T11:00:00.000Z", t)).toEqual({ seconds: 0, expired: true, label: "00:00" });
  });
  it("mostra a fila na ordem, só com quem ainda está nela", () => {
    const row = (id: string, position: number, status: string) => ({ id, application_id: id, position, status, called_at: null, expires_at: null, created_at: "2027-01-01" });
    const q = queueOrder([row("c", 3, "aguardando"), row("a", 1, "expirou"), row("b", 2, "chamado"), row("d", 4, "saiu")]);
    expect(q.map((r) => [r.id, r.place])).toEqual([["b", 1], ["c", 2]]);
  });
  it("prazos do admin aceitam só números inteiros razoáveis", () => {
    expect(validDeadline("confirmacao_horas_antes", "12")).toBe(12);
    expect(validDeadline("confirmacao_horas_antes", "24")).toBeNull();
    expect(validDeadline("reserva_minutos", "30")).toBe(30);
    expect(validDeadline("reserva_minutos", "2")).toBeNull();
    expect(validDeadline("reserva_minutos", "abc")).toBeNull();
  });
});

describe("canConfirmNow", () => {
  const now = new Date("2026-12-22T15:00:00Z");
  const base = { status: "confirmed", confirmed_at: null, confirm_deadline: null, starts_at: "2026-12-26T21:00:00Z" };
  it("lets a hired worker confirm before the automatic request", () => {
    expect(canConfirmNow(base, now)).toBe(true);
  });
  it("and while the request is open", () => {
    expect(canConfirmNow({ ...base, confirm_deadline: "2026-12-26T19:00:00Z" }, now)).toBe(true);
  });
  it("not once confirmed, after the deadline, after the start or when no longer hired", () => {
    expect(canConfirmNow({ ...base, confirmed_at: "2026-12-22T10:00:00Z" }, now)).toBe(false);
    expect(canConfirmNow({ ...base, confirm_deadline: "2026-12-22T14:00:00Z" }, now)).toBe(false);
    expect(canConfirmNow({ ...base, starts_at: "2026-12-22T14:00:00Z" }, now)).toBe(false);
    expect(canConfirmNow({ ...base, status: "cancelled" }, now)).toBe(false);
  });
});

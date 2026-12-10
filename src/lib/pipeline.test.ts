import { describe, expect, it } from "vitest";
import { canDismiss, canRemind, filterRows, funnelCounts, pendency, remindResult, type PipelineRow } from "./pipeline";

const now = new Date("2026-12-20T20:00:00Z");
const row = (stage: string, extra: Partial<PipelineRow> = {}): PipelineRow => ({
  application_id: stage, booking_id: "b-" + stage, professional_id: "p", full_name: "Ana", avatar_url: null, role_label: "Bar",
  stage, applied_at: "2026-12-10T10:00:00Z", starts_at: "2026-12-21T22:00:00Z", confirm_deadline: null, confirmed_at: null,
  reminded_at: null, checked_in_at: null, checked_out_at: null, paid_at: null, cancel_reason: null, ...extra,
});

describe("hiring pipeline", () => {
  it("counts everyone who reached each step", () => {
    const rows = [row("candidatou"), row("aguardando_confirmacao"), row("confirmado"), row("entrou"), row("pago"), row("desistiu")];
    expect(funnelCounts(rows).map((f) => f.count)).toEqual([5, 4, 3, 2, 1, 1]);
  });
  it("hides people who gave up from 'Todos' but keeps them in 'Fora'", () => {
    const rows = [row("candidatou"), row("desistiu"), row("cancelado")];
    expect(filterRows(rows, "todos")).toHaveLength(2);
    expect(filterRows(rows, "fora")).toHaveLength(2);
    expect(filterRows(rows, "sem_confirmar")).toHaveLength(0);
  });
  it("lets a reminder go once every 2 hours and only before the start", () => {
    expect(canRemind(row("aguardando_confirmacao"), now)).toBe(true);
    expect(canRemind(row("aguardando_confirmacao", { reminded_at: "2026-12-20T19:00:00Z" }), now)).toBe(false);
    expect(canRemind(row("aguardando_confirmacao", { reminded_at: "2026-12-20T17:59:00Z" }), now)).toBe(true);
    expect(canRemind(row("aguardando_confirmacao", { starts_at: "2026-12-20T19:00:00Z" }), now)).toBe(false);
    expect(canRemind(row("confirmado"), now)).toBe(false);
  });
  it("says what is missing", () => {
    expect(pendency(row("aguardando_confirmacao"), now)).toMatchObject({ tone: "wait" });
    expect(pendency(row("aguardando_confirmacao", { confirm_deadline: "2026-12-21T19:00:00Z" }), now).tone).toBe("alert");
    expect(pendency(row("confirmado", { starts_at: "2026-12-20T19:30:00Z" }), now).text).toMatch(/atrasado 30 min/);
    expect(pendency(row("confirmado"), now).text).toBe("Confirmou presença, aguardando check-in");
    expect(pendency(row("cancelado", { cancel_reason: "sem_resposta" }), now).text).toMatch(/não confirmar/);
    expect(pendency(row("saiu", { checked_out_at: "2026-12-20T05:10:00Z" }), now).text).toMatch(/falta pagar$/);
  });
  it("explains the reminder result", () => {
    expect(remindResult(3, 0)).toBe("Pedido enviado para 3 pessoas.");
    expect(remindResult(1, 2)).toBe("Pedido enviado para 1 pessoa. 2 já receberam um lembrete há menos de 2 horas.");
    expect(remindResult(0, 0)).toMatch(/^Ninguém para lembrar: todos já confirmaram/);
  });
  it("dismissal: only hired people not in the event yet", () => {
    expect(canDismiss(row("confirmado"))).toBe(true);
    expect(canDismiss(row("aguardando_confirmacao"))).toBe(true);
    expect(canDismiss(row("entrou"))).toBe(false);
    expect(canDismiss(row("candidatou", { booking_id: null }))).toBe(false);
    expect(pendency(row("cancelado", { cancel_reason: "dispensado" })).text).toBe("Dispensado pela empresa");
  });
});

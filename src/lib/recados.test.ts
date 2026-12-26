import { describe, expect, it } from "vitest";
import { recadoCounts, recadoState, recadosLinkVisible, silentMinutes } from "@/lib/recados";

const base = { priority: "urgente", created_at: "2026-12-23T22:00:00Z", read_at: null, response: null, response_note: null, responded_at: null };
const at = (min: number) => new Date(new Date(base.created_at).getTime() + min * 60_000);

describe("recados", () => {
  it("shows the answer first", () => {
    expect(recadoState({ ...base, response: "indo" }, at(1)).label).toBe("A CAMINHO");
    expect(recadoState({ ...base, response: "nao_consigo" }, at(1)).tone).toBe("bad");
  });
  it("an urgent recado without answer turns into an alert after the limit", () => {
    expect(recadoState(base, at(3)).label).toBe("NÃO LIDO");
    expect(recadoState({ ...base, read_at: "x" }, at(3)).label).toBe("LIDO");
    expect(recadoState(base, at(7)).label).toBe("SEM RESPOSTA HÁ 7 MIN");
    expect(silentMinutes({ ...base, priority: "normal" }, at(60), 5)).toBeNull();
  });
  it("counts sent, read, going and can't", () => {
    expect(recadoCounts([{ ...base, read_at: "x", response: "indo" }, { ...base, response: "nao_consigo" }, base]))
      .toEqual({ sent: 3, read: 1, going: 1, cant: 1 });
  });
});

describe("recadosLinkVisible", () => {
  const now = new Date("2026-12-26T12:00:00Z");
  const b = (starts: string, ends: string, status = "confirmed") => ({ status, starts_at: starts, ends_at: ends });
  it("shows with unread recados at any time", () => {
    expect(recadosLinkVisible(1, [], now)).toBe(true);
  });
  it("shows from 3 h before to 24 h after a hired event", () => {
    expect(recadosLinkVisible(0, [b("2026-12-26T14:30:00Z", "2026-12-26T22:00:00Z")], now)).toBe(true);
    expect(recadosLinkVisible(0, [b("2026-12-26T16:00:00Z", "2026-12-26T22:00:00Z")], now)).toBe(false);
    expect(recadosLinkVisible(0, [b("2026-12-25T00:00:00Z", "2026-12-25T13:00:00Z")], now)).toBe(true);
    expect(recadosLinkVisible(0, [b("2026-12-24T00:00:00Z", "2026-12-25T11:00:00Z")], now)).toBe(false);
  });
  it("ignores cancelled bookings", () => {
    expect(recadosLinkVisible(0, [b("2026-12-26T11:00:00Z", "2026-12-26T22:00:00Z", "cancelled")], now)).toBe(false);
  });
});

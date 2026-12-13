import { describe, expect, it } from "vitest";
import { bookingDone, unseenHires } from "@/lib/hired";

const now = new Date("2026-12-13T15:00:00Z");
const b = (id: string, created: string, ends: string, status = "confirmed") => ({ id, status, created_at: created, ends_at: ends });

describe("Você foi contratado ao abrir o app", () => {
  it("mostra contratações recentes ainda não vistas, para trabalhos que não acabaram", () => {
    const list = [
      b("novo", "2026-12-13T14:00:00Z", "2026-12-14T02:00:00Z"),
      b("visto", "2026-12-13T13:00:00Z", "2026-12-14T02:00:00Z"),
      b("antigo", "2026-12-01T10:00:00Z", "2026-12-20T02:00:00Z"),
      b("acabou", "2026-12-12T10:00:00Z", "2026-12-12T20:00:00Z"),
      b("cancelado", "2026-12-13T14:30:00Z", "2026-12-14T02:00:00Z", "cancelled"),
    ];
    expect(unseenHires(list, new Set(["visto"]), now).map((x) => x.id)).toEqual(["novo"]);
    const worked = { ...b("ja-trabalhou", "2026-12-13T14:00:00Z", "2026-12-14T02:00:00Z"), checked_in_at: "2026-12-13T14:50:00Z", checked_out_at: "2026-12-13T15:48:00Z" };
    expect(unseenHires([worked], new Set(), now)).toEqual([]);
  });
  it("mais antiga primeiro", () => {
    const list = [b("b", "2026-12-13T14:00:00Z", "2026-12-15T00:00:00Z"), b("a", "2026-12-12T14:00:00Z", "2026-12-15T00:00:00Z")];
    expect(unseenHires(list, new Set(), now).map((x) => x.id)).toEqual(["a", "b"]);
  });
});

describe("trabalho já acabou para o profissional", () => {
  const now = new Date("2026-12-13T21:00:00Z");
  it("fim passado, saída registrada ou vaga encerrada pela empresa", () => {
    expect(bookingDone({ ends_at: "2026-12-31T23:00:00Z" }, now)).toBe(false);
    expect(bookingDone({ ends_at: "2026-12-13T20:00:00Z" }, now)).toBe(true);
    expect(bookingDone({ ends_at: "2026-12-31T23:00:00Z", checked_out_at: "2026-12-13T19:00:00Z" }, now)).toBe(true);
    expect(bookingDone({ ends_at: "2026-12-31T23:00:00Z", jobs: { status: "closed" } }, now)).toBe(true);
  });
});

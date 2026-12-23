import { describe, expect, it } from "vitest";
import { recadoCounts, recadoState, silentMinutes } from "@/lib/recados";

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

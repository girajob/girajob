import { describe, expect, it } from "vitest";
import { onePerApplicant } from "./applicant-tries";

const t = (id: string, pro: string, status: string, at: string, hired = false) => ({ id, pro, status, applied_at: at, hired, reserve: false });

describe("onePerApplicant", () => {
  it("desistiu e voltou contratada vira uma linha com histórico", () => {
    const rows = onePerApplicant([t("1", "aline", "withdrawn", "2026-12-19T16:29:00Z"), t("2", "aline", "hired", "2026-12-19T16:30:00Z", true)]);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.id).toBe("2");
    expect(rows[0]!.historyText).toBe("Desistiu 1× antes");
    expect(rows[0]!.earlier.map((r) => r.id)).toEqual(["1"]);
  });
  it("pessoas diferentes ficam separadas e sem histórico", () => {
    const rows = onePerApplicant([t("1", "a", "pending", "2026-12-19T10:00:00Z"), t("2", "b", "pending", "2026-12-19T11:00:00Z")]);
    expect(rows.map((r) => r.historyText)).toEqual([null, null]);
  });
  it("só desistências mostra a mais nova", () => {
    const rows = onePerApplicant([t("1", "a", "withdrawn", "2026-12-19T10:00:00Z"), t("2", "a", "withdrawn", "2026-12-19T11:00:00Z")]);
    expect(rows[0]!.id).toBe("2");
    expect(rows[0]!.historyText).toBe("Desistiu 1× antes");
  });
});

import { looksLikeWorker } from "@/components/switch-to-pro";
describe("looksLikeWorker", () => {
  it("CPF e sem vaga parece profissional", () => expect(looksLikeWorker("123.456.789-09", 0)).toBe(true));
  it("sem documento e sem vaga parece profissional", () => expect(looksLikeWorker(null, 0)).toBe(true));
  it("CNPJ não", () => expect(looksLikeWorker("12.345.678/0001-90", 0)).toBe(false));
  it("com vaga não", () => expect(looksLikeWorker(null, 2)).toBe(false));
});

import { describe, expect, it } from "vitest";
import { deletionConclusion, reasonLabel, type DeletionReport } from "./account-deletion";

const base: DeletionReport = {
  total: 10, previous: 4, all_time: 20, with_reason: 8, by_reason: [], by_city: [{ city: "Sem cidade", n: 2 }, { city: "Macapá · AP", n: 5 }],
  profile: { never_applied: 3, applied_not_hired: 4, hired_not_worked: 1, worked: 2, pending: 1, approved: 9, contractors: 0, unknown: 0 },
  tenure: { d7: 5, d30: 3, d90: 1, more: 1 }, recent: [],
};

describe("account deletion report", () => {
  it("labels reasons", () => {
    expect(reasonLabel("valores")).toBe("Os valores pagos não compensam");
    expect(reasonLabel(null)).toBe("Não informou");
    expect(reasonLabel("texto")).toMatch(/Só escreveu/);
  });
  it("says where to act", () => {
    expect(deletionConclusion(base)).toBe("70% saíram sem nunca terem sido contratados, a maior parte de Macapá · AP: falta vaga onde essas pessoas estão.");
    expect(deletionConclusion({ ...base, profile: { ...base.profile, never_applied: 0, applied_not_hired: 1, worked: 7 } })).toMatch(/^70% saíram depois de trabalhar/);
    expect(deletionConclusion({ ...base, total: 2 })).toBeNull();
  });
});

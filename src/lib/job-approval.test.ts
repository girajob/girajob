import { describe, expect, it } from "vitest";
import { jobPill, reviewFlags } from "./job-approval";

describe("job approval", () => {
  it("shows review and rejection instead of draft", () => {
    expect(jobPill({ status: "draft", approval: "pendente", submitted_at: "2026-12-09T10:00:00Z" })).toEqual({ status: "paused", label: "Em análise" });
    expect(jobPill({ status: "draft", approval: "pendente", submitted_at: null })).toEqual({ status: "draft" });
    expect(jobPill({ status: "draft", approval: "recusada" }).label).toBe("Recusada");
    expect(jobPill({ status: "published", approval: "aprovada" })).toEqual({ status: "published" });
  });
  it("flags urgent events and long waits", () => {
    const now = new Date("2026-12-09T20:00:00Z");
    expect(reviewFlags("2026-12-10T10:00:00Z", "2026-12-09T19:30:00Z", now)).toEqual({ urgent: true, late: false, waited: "há menos de 1 h" });
    expect(reviewFlags("2026-12-15T10:00:00Z", "2026-12-09T07:00:00Z", now)).toEqual({ urgent: false, late: true, waited: "há 13 h" });
  });
});

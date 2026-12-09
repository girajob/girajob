import { describe, expect, it } from "vitest";
import { badges, medal, ranked, score, type RankRow } from "./ranking";

const row = (x: Partial<RankRow>): RankRow => ({
  professional_id: "p", full_name: "Ana", avatar_url: null, city: null, state: null, member_since: "2026-01-01",
  events: 0, compliments: 0, rating: null, ratings: 0, teams: 0, referrals: 0, referrals_worked: 0, incidents: 0,
  no_shows: 0, rewards: 0, last_reward: null, last_event: null, ...x,
});

describe("worker ranking", () => {
  it("scores good work and takes points for faults", () => {
    expect(score(row({ events: 30, compliments: 4, teams: 2, referrals: 3, referrals_worked: 1, rating: 4.9, ratings: 10 }))).toBe(300 + 60 + 40 + 10 + 6 + 20);
    expect(score(row({ events: 5, no_shows: 1, incidents: 1 }))).toBe(50 - 40 - 30);
  });
  it("gives medals by events and lowers them with many faults", () => {
    expect(medal(row({ events: 4 })).label).toBe("Começando");
    expect(medal(row({ events: 5 })).label).toBe("Bronze");
    expect(medal(row({ events: 30 })).label).toBe("Ouro");
    expect(medal(row({ events: 30, no_shows: 2, incidents: 1 })).label).toBe("Prata");
    expect(medal(row({ events: 6, no_shows: 3 })).label).toBe("Começando");
    expect(medal(row({ events: 80 })).label).toBe("Diamante");
  });
  it("lists badges and sorts", () => {
    expect(badges(row({ teams: 3, compliments: 5, rating: 5, ratings: 6, referrals_worked: 3, events: 12 }))).toEqual(["Querida pelas empresas", "Muitos elogios", "Nota máxima", "Traz gente boa", "Nunca faltou"]);
    const rows = [row({ full_name: "A", events: 3, referrals: 9 }), row({ full_name: "B", events: 9 })];
    expect(ranked(rows, "score").map((r) => r.full_name)).toEqual(["B", "A"]);
    expect(ranked(rows, "referrals").map((r) => r.full_name)).toEqual(["A", "B"]);
  });
});

// Company home cards: the numbers that matter for the events still to come (tested).

type B = { status: string; confirmed_at?: string | null };
type J = { status: string; starts_at: string; ends_at: string; positions: number; bookings: B[] };

export function upcomingStats(jobs: J[], now = new Date()) {
  const next = jobs.filter((j) => j.status !== "draft" && j.status !== "closed" && new Date(j.ends_at) > now);
  const hired = next.flatMap((j) => j.bookings).filter((b) => b.status !== "cancelled");
  return {
    events: next.length,
    goal: next.reduce((s, j) => s + Number(j.positions || 0), 0),
    hired: hired.length,
    confirmed: hired.filter((b) => !!b.confirmed_at).length,
  };
}

/** "23 candidaturas · 16% das visualizações" */
export function conversionText(applications: number, views: number): string {
  if (!views) return "Ainda sem visualizações contadas";
  return `${applications} ${applications === 1 ? "candidatura" : "candidaturas"} · ${Math.round((applications / views) * 100)}% das visualizações`;
}

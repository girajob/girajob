// Presence of a several-day event, from job_days_board rows (one row per person per day). Pure, tested.
export type DayRow = {
  booking_id: string;
  name: string | null;
  role_label: string | null;
  pay_amount: number;
  day_no: number;
  starts_at: string;
  checked_in_at: string | null;
  late_minutes: number | null;
  exit_outcome: string | null;
  state: string;
};
const NO_PAY = new Set(["liberado_sem_pagamento", "dispensado_sem_pagamento"]);
const WORKED = new Set(["no_horario", "atrasou", "hoje_entrou"]);

export type PersonDays = {
  booking_id: string;
  name: string;
  role: string | null;
  days: DayRow[];
  worked: number;
  late: number;
  absent: number;
  toPay: number;
};

export function byPerson(rows: DayRow[]): PersonDays[] {
  const map = new Map<string, PersonDays>();
  for (const r of rows) {
    const p = map.get(r.booking_id) ?? {
      booking_id: r.booking_id,
      name: r.name ?? "Profissional",
      role: r.role_label,
      days: [],
      worked: 0,
      late: 0,
      absent: 0,
      toPay: 0,
    };
    p.days.push(r);
    if (WORKED.has(r.state)) {
      p.worked += 1;
      if (!NO_PAY.has(r.exit_outcome ?? "")) p.toPay += Number(r.pay_amount) || 0;
    }
    if (r.state === "atrasou") p.late += 1;
    if (r.state === "falta") p.absent += 1;
    map.set(r.booking_id, p);
  }
  return [...map.values()].map((p) => ({ ...p, days: p.days.sort((a, b) => a.day_no - b.day_no) }));
}

export function eventSummary(people: PersonDays[]) {
  const worked = people.reduce((s, p) => s + p.worked, 0);
  const late = people.reduce((s, p) => s + p.late, 0);
  const absent = people.reduce((s, p) => s + p.absent, 0);
  const closed = worked + absent;
  return {
    worked,
    late,
    absent,
    onTimePct: worked ? Math.round(((worked - late) / worked) * 100) : null,
    presencePct: closed ? Math.round((worked / closed) * 100) : null,
    toPay: Math.round(people.reduce((s, p) => s + p.toPay, 0) * 100) / 100,
  };
}

export const DAY_STATE: Record<string, { label: string; short: string }> = {
  no_horario: { label: "No horário", short: "✓" },
  atrasou: { label: "Atrasou", short: "⚠" },
  falta: { label: "Faltou", short: "✗" },
  hoje_entrou: { label: "Hoje: entrou", short: "✓" },
  hoje_aguardando: { label: "Hoje: ainda não entrou", short: "…" },
  hoje: { label: "Hoje", short: "·" },
  futuro: { label: "Ainda não aconteceu", short: "·" },
};

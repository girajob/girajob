export const brl = (v: number | string | null | undefined) =>
  Number(v ?? 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export const fmtDate = (d: string | Date) =>
  new Date(d).toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "short" });

export const fmtTime = (d: string | Date) =>
  new Date(d).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });

/** "ter., 15 de dez. · 12:00–18:00", or with the end day when it ends another day: "… · 12:00 – qua., 16 de dez. 10:00". */
export const fmtShift = (s: string, e: string) =>
  fmtDate(s) === fmtDate(e) ? `${fmtDate(s)} · ${fmtTime(s)}–${fmtTime(e)}` : `${fmtDate(s)} · ${fmtTime(s)} – ${fmtDate(e)} ${fmtTime(e)}`;

/** "às 15:00", or "em 31/12 às 15:00" when it is not today. */
export function whenText(iso: string, now = new Date()) {
  const d = new Date(iso);
  const time = d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "America/Sao_Paulo" });
  const day = d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });
  const today = now.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "America/Sao_Paulo" });
  return day === today ? `às ${time}` : `em ${day} às ${time}`;
}

export function errMsg(e: unknown) {
  if (e && typeof e === "object" && "message" in e) {
    const err = e as { message: string; details?: string | null };
    // Entries open a few hours before the start (bookings_checkin_window).
    if (err.message === "cedo_demais") {
      try { const at = (JSON.parse(err.details ?? "{}") as { opens_at?: string }).opens_at; if (at) return `Ainda é cedo: a entrada abre ${whenText(at)}.`; } catch { /* no detail */ }
      return "Ainda é cedo para registrar a entrada.";
    }
    return String(err.message);
  }
  return "Algo deu errado. Tente novamente.";
}

export const toDateInput = (d: string | Date) => {
  const x = new Date(d);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}`;
};
export const toTimeInput = (d: string | Date) => {
  const x = new Date(d);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(x.getHours())}:${p(x.getMinutes())}`;
};

/** "15:00", or "31/12 15:00" when it is not today (São Paulo). */
export function dayTime(iso: string, now = new Date()) {
  const opt = { timeZone: "America/Sao_Paulo" } as const;
  const d = new Date(iso);
  const time = d.toLocaleTimeString("pt-BR", { ...opt, hour: "2-digit", minute: "2-digit" });
  const day = d.toLocaleDateString("pt-BR", { ...opt, day: "2-digit", month: "2-digit" });
  return day === now.toLocaleDateString("pt-BR", { ...opt, day: "2-digit", month: "2-digit" }) ? time : `${day} ${time}`;
}

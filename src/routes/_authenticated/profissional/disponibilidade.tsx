import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PageHeader, Spinner } from "@/components/gj";
import { useMe } from "@/lib/session";
import { errMsg } from "@/lib/format";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/profissional/disponibilidade")({
  head: () => ({ meta: [{ title: "Minha disponibilidade — GiraJob" }] }),
  component: Availability,
});

const WEEK = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const MONTHS = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
const RADII = [5, 10, 20, 50, 100, 200];
const MAX_RADIUS_KM = 500;
const iso = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

function Availability() {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const now = new Date();
  const [ym, setYm] = useState({ y: now.getFullYear(), m: now.getMonth() });
  const [busy, setBusy] = useState(false);
  const [typing, setTyping] = useState(false);
  const [other, setOther] = useState("");
  const rows = useQuery({
    queryKey: ["my-availability"],
    queryFn: async () => {
      const { data, error } = await supabase.from("availability").select("id, weekday, day, available");
      if (error) throw error;
      return data;
    },
  });
  if (rows.isLoading || !me?.profile) return <Spinner />;
  if (rows.isError) return <p role="alert" className="text-sm text-destructive">Não foi possível carregar sua disponibilidade agora.</p>;

  const weekly = new Map((rows.data ?? []).filter((r) => r.weekday !== null).map((r) => [r.weekday as number, r]));
  const daily = new Map((rows.data ?? []).filter((r) => r.day).map((r) => [r.day as string, r]));
  // A weekday with no rule counts as free.
  const weekFree = (wd: number) => weekly.get(wd)?.available ?? true;
  const dayFree = (date: string, wd: number) => daily.get(date)?.available ?? weekFree(wd);

  async function run(fn: () => PromiseLike<{ error: unknown }>) {
    setBusy(true);
    const { error } = await fn();
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return false; }
    await qc.invalidateQueries({ queryKey: ["my-availability"] });
    return true;
  }
  async function toggleWeekday(wd: number) {
    const cur = weekly.get(wd);
    if (cur) await run(() => supabase.from("availability").update({ available: !cur.available }).eq("id", cur.id));
    else await run(() => supabase.from("availability").insert({ weekday: wd, available: false }));
  }
  // Tapping a day flips it against its weekday rule; tapping again goes back to the rule.
  async function toggleDay(date: string, wd: number) {
    const cur = daily.get(date);
    if (cur) await run(() => supabase.from("availability").delete().eq("id", cur.id));
    else await run(() => supabase.from("availability").insert({ day: date, available: !weekFree(wd) }));
  }
  async function setRadius(km: number) {
    if (await run(() => supabase.from("profiles").update({ max_distance_km: km }).eq("id", me!.user.id))) {
      await qc.invalidateQueries({ queryKey: ["me"] });
    }
  }

  const first = new Date(ym.y, ym.m, 1).getDay();
  const days = new Date(ym.y, ym.m + 1, 0).getDate();
  const today = iso(now.getFullYear(), now.getMonth(), now.getDate());
  const shift = (d: number) => setYm(({ y, m }) => { const t = new Date(y, m + d, 1); return { y: t.getFullYear(), m: t.getMonth() }; });
  const freeCount = Array.from({ length: days }, (_, i) => i + 1).filter((d) => dayFree(iso(ym.y, ym.m, d), new Date(ym.y, ym.m, d).getDay())).length;
  const radius = me.profile.max_distance_km ?? null;
  const custom = radius != null && !RADII.includes(radius);

  return (
    <div className="max-w-xl space-y-5">
      <PageHeader title="Quando você pode trabalhar?" subtitle="As vagas dos seus dias livres e perto de você aparecem primeiro." />

      <section className="space-y-3 rounded-2xl border bg-card p-4 shadow-card">
        <h2 className="font-bold">Toda semana</h2>
        <div className="flex flex-wrap gap-2">
          {WEEK.map((w, wd) => {
            const on = weekFree(wd);
            return (
              <button key={w} type="button" disabled={busy} aria-pressed={on} onClick={() => toggleWeekday(wd)}
                className={cn("min-h-10 rounded-full border px-4 text-sm font-bold transition", on ? "border-primary bg-primary text-primary-foreground" : "bg-card text-muted-foreground line-through")}>
                {w}
              </button>
            );
          })}
        </div>
        <p className="text-xs text-muted-foreground">Toque para marcar os dias da semana em que você não trabalha.</p>
      </section>

      <section className="space-y-3 rounded-2xl border bg-card p-4 shadow-card">
        <div className="flex items-center justify-between">
          <Button variant="ghost" size="icon" aria-label="Mês anterior" onClick={() => shift(-1)}><ChevronLeft /></Button>
          <div className="text-center">
            <div className="font-bold capitalize">{MONTHS[ym.m]} de {ym.y}</div>
            <div className="text-xs text-muted-foreground">{freeCount} dias livres</div>
          </div>
          <Button variant="ghost" size="icon" aria-label="Próximo mês" onClick={() => shift(1)}><ChevronRight /></Button>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center text-xs font-semibold text-muted-foreground">{WEEK.map((w) => <span key={w}>{w[0]}</span>)}</div>
        <div className="grid grid-cols-7 gap-1">
          {Array.from({ length: first }, (_, i) => <span key={`b${i}`} />)}
          {Array.from({ length: days }, (_, i) => {
            const d = i + 1; const date = iso(ym.y, ym.m, d); const wd = new Date(ym.y, ym.m, d).getDay();
            const free = dayFree(date, wd); const past = date < today; const changed = daily.has(date);
            return (
              <button key={date} type="button" disabled={busy || past} onClick={() => toggleDay(date, wd)}
                aria-label={`${d}: ${free ? "livre" : "ocupado"}`}
                className={cn("aspect-square rounded-xl text-sm font-bold transition disabled:opacity-40",
                  free ? "bg-success-soft text-success" : "bg-muted text-muted-foreground line-through",
                  changed && "ring-2 ring-primary", date === today && "outline outline-2 outline-offset-1 outline-cta")}>
                {d}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap gap-4 text-xs text-muted-foreground">
          <span className="flex items-center gap-1.5"><span className="size-3 rounded bg-success-soft" /> Livre</span>
          <span className="flex items-center gap-1.5"><span className="size-3 rounded bg-muted" /> Ocupado</span>
          <span className="flex items-center gap-1.5"><span className="size-3 rounded ring-2 ring-primary" /> Mudado só neste dia</span>
        </div>
      </section>

      <section className="space-y-3 rounded-2xl border bg-card p-4 shadow-card">
        <h2 className="font-bold">Até onde você vai?</h2>
        <div className="flex flex-wrap gap-2">
          {RADII.map((km) => (
            <button key={km} type="button" disabled={busy} aria-pressed={radius === km} onClick={() => { setTyping(false); void setRadius(km); }}
              className={cn("min-h-10 rounded-full border px-4 text-sm font-bold", radius === km && !typing ? "border-foreground bg-foreground text-background" : "bg-card")}>
              {km} km
            </button>
          ))}
          <button type="button" disabled={busy} aria-pressed={typing || custom} onClick={() => { setTyping(true); setOther(custom && radius ? String(radius) : ""); }}
            className={cn("min-h-10 rounded-full border px-4 text-sm font-bold", typing || custom ? "border-foreground bg-foreground text-background" : "bg-card")}>
            {custom && !typing ? `${radius} km` : "Outro"}
          </button>
        </div>
        {typing && (
          <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); const km = Math.round(Number(other)); if (km >= 1 && km <= MAX_RADIUS_KM) { void setRadius(km).then(() => setTyping(false)); } }}>
            <Input aria-label="Distância em km" type="number" inputMode="numeric" min={1} max={MAX_RADIUS_KM} value={other} onChange={(e) => setOther(e.target.value)} className="w-28" placeholder="Ex.: 80" autoFocus />
            <span className="text-sm text-muted-foreground">km</span>
            <Button type="submit" size="sm" variant="cta" disabled={busy || !(Number(other) >= 1 && Number(other) <= MAX_RADIUS_KM)}>Salvar</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setTyping(false)}>Cancelar</Button>
            {other !== "" && !(Number(other) >= 1 && Number(other) <= MAX_RADIUS_KM) && <span className="w-full text-xs text-destructive">Digite de 1 a {MAX_RADIUS_KM} km.</span>}
          </form>
        )}
        <p className="text-xs text-muted-foreground">Contamos a distância a partir da localização aproximada do seu perfil.</p>
      </section>
    </div>
  );
}

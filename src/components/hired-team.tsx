import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { MessageCircle, Phone, Star } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useMediaUrl } from "@/lib/media";
import { HIRED_STAGES, pendency, type PipelineRow, type Tone } from "@/lib/pipeline";
import { EXIT_LABEL } from "@/lib/early-exit";
import { ExitDialog } from "@/components/early-exit";
import { RatingBadgeView, useRatingBadges } from "@/components/rating-badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { phoneLinks } from "@/lib/phone-link";

const TONE: Record<Tone, string> = {
  ok: "bg-primary-soft text-primary",
  wait: "bg-cta-soft text-cta-ink",
  alert: "bg-destructive/10 text-destructive",
  off: "bg-muted text-muted-foreground",
};

export const initials = (name: string | null) => (name ?? "?").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("");

/** The person's selfie (profile photo), or their initials while it loads / when there is none. */
export function PersonPhoto({ path, name, className }: { path: string | null; name: string | null; className?: string }) {
  const url = useMediaUrl(path);
  return url
    ? <img src={url} alt={`Foto de ${name ?? "profissional"}`} className={cn("rounded-full object-cover", className)} loading="lazy" />
    : <span aria-hidden className={cn("flex items-center justify-center rounded-full bg-primary-soft font-extrabold text-primary", className)}>{initials(name)}</span>;
}

/** Company job page: everyone hired, with the selfie big enough to recognise the person at the door. */
export function HiredTeam({ jobId, canAct = false, canLists = false }: { jobId: string; canAct?: boolean; canLists?: boolean }) {
  const [open, setOpen] = useState<PipelineRow | null>(null);
  const q = useQuery({
    queryKey: ["job-pipeline", jobId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("job_pipeline", { _job: jobId });
      if (error) throw error;
      return (data ?? []) as PipelineRow[];
    },
    refetchInterval: 60_000,
  });
  const exits = useQuery({
    queryKey: ["job-exit-outcomes", jobId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("job_exit_outcomes", { _job: jobId });
      if (error) throw error;
      return new Map((data ?? []).map((x) => [x.booking_id, x]));
    },
  });
  const leaves = useQuery({
    queryKey: ["job-leave-requests", jobId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("job_leave_requests", { _job: jobId });
      if (error) return new Map<string, string | null>();  // members without gate/vagas permission
      return new Map((data ?? []).map((x) => [x.booking_id, x.note]));
    },
    refetchInterval: 30_000,
  });
  const phones = useQuery({
    queryKey: ["job-hired-contacts", jobId],
    enabled: canLists,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("job_hired_contacts", { _job: jobId });
      if (error) return new Map<string, string>();
      return new Map((data ?? []).map((x) => [x.booking_id, x.phone]));
    },
  });
  const team = (q.data ?? []).filter((r) => r.booking_id && HIRED_STAGES.includes(r.stage))
    .map((r) => ({ ...r, exit_outcome: exits.data?.get(r.booking_id!)?.exit_outcome ?? null }));
  if (!team.length) return null;
  return (
    <section aria-labelledby="equipe-titulo" className="rounded-2xl border bg-card p-4 shadow-card">
      <h2 id="equipe-titulo" className="text-lg font-extrabold">Equipe contratada <span className="font-normal text-muted-foreground">({team.length})</span></h2>
      <p className="mb-3 text-sm text-muted-foreground">Toque na pessoa para ver a foto grande e o histórico, ou ligue direto pelo cartão.</p>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {team.map((r) => {
          const p = pendency(r);
          return (
            <li key={r.application_id} className="flex flex-col overflow-hidden rounded-2xl border bg-card transition hover:border-primary">
              <button type="button" onClick={() => setOpen(r)} className="flex flex-1 flex-col items-center gap-1.5 p-3 pb-2 text-center">
                <PersonPhoto path={r.avatar_url} name={r.full_name} className="size-20 text-xl" />
                <span className="line-clamp-2 text-sm font-bold leading-tight">{r.full_name ?? "Profissional"}</span>
                {r.role_label && <span className="line-clamp-1 text-[11px] font-bold uppercase tracking-wide text-primary">{r.role_label}</span>}
                <span className={cn("rounded-md px-1.5 py-0.5 text-[11px] font-bold", TONE[p.tone])}>{p.text}</span>
                {leaves.data?.has(r.booking_id!) && <span className="rounded-md bg-destructive px-1.5 py-0.5 text-[11px] font-bold text-destructive-foreground">Pediu para sair</span>}
                {exits.data?.get(r.booking_id!) && <span className={cn("rounded-md px-1.5 py-0.5 text-[11px] font-bold", exits.data.get(r.booking_id!)!.exit_outcome === "dispensado_pago" ? "bg-muted text-foreground" : "bg-destructive/10 text-destructive")}>{EXIT_LABEL[exits.data.get(r.booking_id!)!.exit_outcome]}</span>}
                <span className="text-[11px] font-semibold text-muted-foreground">Ver histórico</span>
              </button>
              {(() => {
                const tel = phoneLinks(phones.data?.get(r.booking_id!));
                if (!tel) return null;
                return (
                  <div className="border-t bg-muted/40 px-2 py-2">
                    <p className="mb-1.5 flex items-center justify-center gap-1 text-xs font-bold tabular-nums"><Phone className="size-3.5 text-muted-foreground" /> {tel.text}</p>
                    <div className="grid grid-cols-2 gap-1.5">
                      <a href={tel.tel} aria-label={`Ligar para ${r.full_name ?? "a pessoa"}`} className="flex items-center justify-center gap-1 rounded-lg border bg-card py-1.5 text-xs font-bold"><Phone className="size-3.5" /> Ligar</a>
                      <a href={tel.whatsapp} target="_blank" rel="noreferrer" aria-label={`WhatsApp de ${r.full_name ?? "a pessoa"}`} className="flex items-center justify-center gap-1 rounded-lg border bg-card py-1.5 text-xs font-bold text-success"><MessageCircle className="size-3.5" /> WhatsApp</a>
                    </div>
                  </div>
                );
              })()}
            </li>
          );
        })}
      </ul>
      {open && <PersonDialog jobId={jobId} row={open} canAct={canAct} phone={phones.data?.get(open.booking_id ?? "") ?? null} exitNote={exits.data?.get(open.booking_id ?? "")?.exit_note ?? leaves.data?.get(open.booking_id ?? "") ?? null} onClose={() => setOpen(null)} />}
    </section>
  );
}

function PersonDialog({ jobId, row, canAct, phone, exitNote, onClose }: { jobId: string; row: PipelineRow; canAct: boolean; phone: string | null; exitNote: string | null; onClose: () => void }) {
  const tel = phoneLinks(phone);
  const [exiting, setExiting] = useState(false);
  const badges = useRatingBadges([row.professional_id]);
  const inside = row.stage === "entrou" || row.stage === "saiu";
  const h = useQuery({
    queryKey: ["job-person-history", jobId, row.professional_id],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("job_person_history", { _job: jobId, _pro: row.professional_id });
      if (error) throw error;
      return data?.[0] ?? null;
    },
  });
  const p = pendency(row);
  const d = h.data;
  const stats: [string, string | number, boolean?][] = d ? [
    ["Eventos trabalhados", d.events],
    ["Faltas", d.no_shows, d.no_shows > 0],
    ["Chegou atrasado", d.late, d.late > 0],
    ["Desistiu em cima da hora", d.late_cancels, d.late_cancels > 0],
  ] : [];
  if (exiting && row.booking_id) return <ExitDialog bookingId={row.booking_id} name={row.full_name ?? "Profissional"} jobId={jobId} alreadyOut={row.stage === "saiu"} onClose={onClose} />;
  const since = d?.first_event ? new Date(d.first_event).toLocaleDateString("pt-BR", { month: "long", year: "numeric" }) : null;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] max-w-sm overflow-y-auto">
        <DialogHeader className="items-center text-center">
          <PersonPhoto path={row.avatar_url} name={row.full_name} className="size-28 text-3xl" />
          <DialogTitle className="mt-1 text-xl">{row.full_name ?? "Profissional"}</DialogTitle>
          <DialogDescription className="flex flex-wrap items-center justify-center gap-1.5">
            <span>{row.role_label ?? "Profissional"}</span>
            <span className={cn("rounded-md px-1.5 py-0.5 text-xs font-bold", TONE[p.tone])}>{p.text}</span>
          </DialogDescription>
        </DialogHeader>

        {tel && (
          <div className="space-y-2 rounded-2xl border bg-card p-3">
            <p className="flex items-center justify-center gap-1.5 whitespace-nowrap font-display text-lg font-extrabold tabular-nums"><Phone className="size-4 text-muted-foreground" /> {tel.text}</p>
            <div className="grid grid-cols-2 gap-2">
              <Button asChild variant="outline"><a href={tel.tel}><Phone /> Ligar</a></Button>
              <Button asChild variant="outline"><a href={tel.whatsapp} target="_blank" rel="noreferrer"><MessageCircle /> WhatsApp</a></Button>
            </div>
          </div>
        )}

        {h.isLoading ? <p className="text-center text-sm text-muted-foreground">Carregando o histórico…</p> : !d ? null : (
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-bold">Histórico na GiraJob</p>
              <RatingBadgeView b={badges.data?.get(row.professional_id)} />
            </div>
            <dl className="grid grid-cols-4 divide-x rounded-2xl border bg-card py-2.5">
              {stats.map(([label, value, bad]) => (
                <div key={label} className="flex flex-col items-center px-1 text-center">
                  <dd className={cn("font-display text-2xl font-extrabold leading-none tabular-nums", bad && "text-destructive")}>{value}</dd>
                  <dt className="mt-1 text-[10px] font-semibold leading-tight text-muted-foreground">{STAT_SHORT[label] ?? label}</dt>
                </div>
              ))}
            </dl>
            {since && <p className="text-center text-xs text-muted-foreground">Na GiraJob desde {since}</p>}
          </div>
        )}

        {exitNote && <p className="rounded-xl bg-muted p-3 text-sm"><span className="font-semibold">Motivo da saída:</span> {exitNote}</p>}
        {canAct && inside && row.booking_id && (
          <Button variant="outline" className="w-full border-destructive/40 text-destructive hover:bg-destructive/10" onClick={() => setExiting(true)}>
            {row.stage === "entrou" ? "Registrar saída antes do fim" : "Mudar como foi a saída"}
          </Button>
        )}
        {!tel && <p className="text-center text-xs text-muted-foreground">O telefone aparece para quem tem a permissão “Ver equipe e listas”.</p>}
      </DialogContent>
    </Dialog>
  );
}

const STAT_SHORT: Record<string, string> = {
  "Eventos trabalhados": "Eventos",
  "Faltas": "Faltas",
  "Chegou atrasado": "Atrasos",
  "Desistiu em cima da hora": "Desistências em cima da hora",
};

import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, CheckCircle2, Star, TriangleAlert } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { EmptyState, PageHeader, Spinner } from "@/components/gj";
import { PersonPhoto } from "@/components/hired-team";
import { brl, fmtDate, fmtShift, fmtTime } from "@/lib/format";
import { EXIT_LABEL } from "@/lib/early-exit";
import { cityLabel } from "@/lib/travel";
import { onePerApplicant, tryLabel } from "@/lib/applicant-tries";
import { cn } from "@/lib/utils";
import { EventPicture } from "@/components/event-picture";

/** Admin view of one job: the hired team with exact ratings and whether each person fits the role. */
export const Route = createFileRoute("/_authenticated/admin/eventos/$id")({
  head: () => ({ meta: [{ title: "Evento — GiraJob" }] }),
  component: AdminEvent,
});

type Person = {
  booking_id: string; professional_id: string; name: string; avatar_url: string | null; city: string | null; state: string | null; role: string | null;
  pay: number | null; status: string; confirmed: boolean; arrived_at: string | null; checked_in_at: string | null; checked_out_at: string | null;
  late_min: number | null; lates: number; starts_at: string;
  no_show: boolean; cancel_reason: string | null; exit_outcome: string | null; exit_note: string | null; distance_km: number | null; travel_city: string | null;
  here_km: number | null; rating: number | null; reviews: number; rating_here: number | null; events: number; no_shows: number; late_cancels: number;
  has_function: boolean; function_name: string | null; times_in_function: number; first_time_company: boolean; training_total: number; training_ack: number;
};
type Applicant = { id: string; pro?: string | null; name: string; avatar_url: string | null; status: string; applied_at: string; role: string | null; reserve: boolean;
  hired: boolean; profile_status: string | null; distance_km: number | null; travel_city: string | null; rating: number | null; has_function: boolean };
type Detail = {
  applicants: Applicant[];
  job: { id: string; title: string; description: string | null; address: string | null; published_at: string | null; status: string; approval: string; city: string; state: string; venue: string | null; banner_url: string | null; starts_at: string; ends_at: string; positions: number; pay: number; payer: string; applications: number };
  company: { id: string; name: string; logo_url: string | null; city: string | null; state: string | null };
  roles: { id: string; label: string; positions: number; pay: number; category: string | null; hired: number }[];
  team: Person[];
};

export function personStatus(p: Pick<Person, "status" | "cancel_reason" | "no_show" | "exit_outcome" | "checked_out_at" | "checked_in_at" | "arrived_at" | "confirmed">) {
  if (p.status === "cancelled") return { text: p.cancel_reason === "dispensado" ? "Dispensado" : "Desistiu / cancelado", tone: "off" as const };
  if (p.no_show) return { text: "Faltou", tone: "alert" as const };
  if (p.exit_outcome) return { text: EXIT_LABEL[p.exit_outcome] ?? "Saiu antes", tone: p.exit_outcome === "dispensado_pago" ? "wait" as const : "alert" as const };
  if (p.checked_out_at) return { text: "Trabalhou e saiu", tone: "ok" as const };
  if (p.checked_in_at) return { text: "No evento", tone: "ok" as const };
  if (p.arrived_at) return { text: "Chegou, na porta", tone: "wait" as const };
  return { text: p.confirmed ? "Presença confirmada" : "Contratado, sem confirmar", tone: p.confirmed ? "ok" as const : "wait" as const };
}
function applicantStatus(a: Applicant) {
  if (a.hired) return { text: "Contratado", tone: "ok" as const };
  if (a.reserve) return { text: "Na reserva", tone: "wait" as const };
  if (a.status === "withdrawn") return { text: "Desistiu", tone: "off" as const };
  if (a.status === "rejected") return { text: "Não escolhido", tone: "off" as const };
  if (a.status === "approved") return { text: "Aprovado", tone: "ok" as const };
  return { text: "Aguardando a empresa", tone: "wait" as const };
}
const TONE = { ok: "bg-success-soft text-success", wait: "bg-cta-soft text-cta-ink", alert: "bg-destructive/10 text-destructive", off: "bg-muted text-muted-foreground" };

function AdminEvent() {
  const { id } = Route.useParams();
  const [showCancelled, setShowCancelled] = useState(false);
  const q = useQuery({
    queryKey: ["admin-job-detail", id],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_job_detail", { _job: id });
      if (error) throw error;
      return data as unknown as Detail;
    },
    refetchInterval: 60_000,
  });
  if (q.isLoading) return <Spinner />;
  const d = q.data;
  if (!d) return <EmptyState icon={TriangleAlert} title="Evento não encontrado" />;
  // One line per person: someone who withdrew and applied again shows once, with the earlier tries as history.
  const people = onePerApplicant(d.applicants);
  const team = d.team.filter((p) => showCancelled || p.status !== "cancelled");
  const cancelled = d.team.length - d.team.filter((p) => p.status !== "cancelled").length;
  const mismatch = d.team.filter((p) => p.status !== "cancelled" && !p.has_function).length;
  return (
    <div className="space-y-5">
      <Link to="/admin/eventos" className="inline-flex items-center gap-1 text-sm font-semibold text-primary"><ArrowLeft className="size-4" /> Eventos</Link>
      {d.job.banner_url ? <EventPicture banner={d.job.banner_url} className="aspect-[21/9] w-full rounded-2xl sm:aspect-[3/1]" /> : <EventPicture banner={null} logo={d.company.logo_url} className="size-20 rounded-2xl" />}
      <PageHeader title={d.job.title} subtitle={`${d.company.name} · ${d.job.venue ? `${d.job.venue} · ` : ""}${d.job.city}/${d.job.state} · ${fmtShift(d.job.starts_at, d.job.ends_at)}`} />
      <section className="grid gap-3 sm:grid-cols-4">
        {[["Contratados", `${d.team.filter((p) => p.status !== "cancelled").length}/${d.job.positions}`], ["Candidaturas", d.job.applications],
          ["Entraram", d.team.filter((p) => p.checked_in_at).length], ["Faltas / atrasos", `${d.team.filter((p) => p.no_show).length} / ${d.team.filter((p) => p.late_min != null).length}`]].map(([l, v]) => (
          <div key={l as string} className="rounded-2xl border bg-card p-3 text-center shadow-card"><p className="text-xs font-semibold text-muted-foreground">{l}</p><p className="text-2xl font-extrabold tabular-nums">{v}</p></div>
        ))}
      </section>
      {(d.job.description || d.job.address) && (
        <section className="rounded-2xl border bg-card p-4 text-sm shadow-card">
          <h2 className="mb-2 font-extrabold">Detalhes da vaga</h2>
          {d.job.address && <p><span className="text-muted-foreground">Endereço: </span>{d.job.address}</p>}
          <p><span className="text-muted-foreground">Quem paga: </span>{d.job.payer === "girajob" ? "GiraJob (depósito da empresa)" : "A empresa, direto"}</p>
          {d.job.published_at && <p><span className="text-muted-foreground">Publicada em: </span>{fmtShift(d.job.published_at, d.job.published_at).split(" ")[0]}</p>}
          {d.job.description && <p className="mt-2 whitespace-pre-line">{d.job.description}</p>}
        </section>
      )}
      <section className="rounded-2xl border bg-card p-4 shadow-card">
        <h2 className="mb-2 font-extrabold">Funções</h2>
        <ul className="divide-y text-sm">
          {d.roles.map((r) => <li key={r.id} className="flex justify-between gap-2 py-1.5"><span>{r.label}{r.category && r.category !== r.label ? <span className="text-muted-foreground"> · {r.category}</span> : null}</span><span className="tabular-nums">{r.hired}/{r.positions} · {brl(r.pay)}</span></li>)}
        </ul>
      </section>
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-extrabold">Equipe contratada</h2>
          {cancelled > 0 && <button type="button" className="text-sm font-semibold text-primary underline" onClick={() => setShowCancelled((v) => !v)}>{showCancelled ? "Esconder" : "Mostrar"} {cancelled} {cancelled === 1 ? "cancelado" : "cancelados"}</button>}
        </div>
        {mismatch > 0 && <p className="rounded-xl bg-cta-soft p-3 text-sm font-semibold text-cta-ink">{mismatch} {mismatch === 1 ? "pessoa não tem" : "pessoas não têm"} a função da vaga no cadastro. Confira abaixo.</p>}
        {!team.length ? <p className="text-sm text-muted-foreground">Ninguém contratado ainda.</p> : (
          <ul className="grid gap-3 md:grid-cols-2">
            {team.map((p) => {
              const s = personStatus(p);
              return (
                <li key={p.booking_id} className="rounded-2xl border bg-card p-4 shadow-card">
                  <div className="flex gap-3">
                    <PersonPhoto path={p.avatar_url} name={p.name} className="size-16 shrink-0 text-lg" />
                    <div className="min-w-0 flex-1">
                      <p className="font-bold">{p.name}</p>
                      <p className="text-sm text-muted-foreground">{p.role ?? "—"} · {cityLabel(p.city)}{p.state ? `/${p.state}` : ""}</p>
                      <div className="mt-1 flex flex-wrap gap-1.5">
                        <span className={cn("rounded-md px-1.5 py-0.5 text-xs font-bold", TONE[s.tone])}>{s.text}</span>
                        {p.late_min != null && <span className="rounded-md bg-destructive/10 px-1.5 py-0.5 text-xs font-bold text-destructive">Chegou {p.late_min} min atrasado</span>}
                        {p.first_time_company && <span className="rounded-md bg-primary-soft px-1.5 py-0.5 text-xs font-bold text-primary">1ª vez com a empresa</span>}
                      </div>
                    </div>
                  </div>
                  <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
                    <dt className="text-muted-foreground">Nota</dt>
                    <dd className="flex items-center gap-1 font-semibold"><Star className="size-4 fill-cta text-cta" />{p.rating != null ? `${String(Number(p.rating).toFixed(1)).replace(".", ",")} (${p.reviews})` : "Sem avaliações"}</dd>
                    {p.rating_here != null && <><dt className="text-muted-foreground">Nota neste evento</dt><dd className="font-semibold">{p.rating_here} ★</dd></>}
                    <dt className="text-muted-foreground">Eventos feitos</dt><dd className="font-semibold tabular-nums">{p.events}</dd>
                    <dt className="text-muted-foreground">Atrasos em outros eventos</dt><dd className={cn("font-semibold tabular-nums", p.lates > 0 && "text-destructive")}>{p.lates}</dd>
                    <dt className="text-muted-foreground">Faltas / desistências</dt><dd className={cn("font-semibold tabular-nums", (p.no_shows || p.late_cancels) && "text-destructive")}>{p.no_shows} / {p.late_cancels}</dd>
                    <dt className="text-muted-foreground">Faz {p.function_name ?? "a função"}?</dt>
                    <dd className={cn("flex items-center gap-1 font-semibold", p.has_function ? "text-success" : "text-destructive")}>{p.has_function ? <><CheckCircle2 className="size-4" /> Sim, no cadastro</> : <><TriangleAlert className="size-4" /> Não está no cadastro</>}</dd>
                    <dt className="text-muted-foreground">Já trabalhou nessa função</dt><dd className="font-semibold tabular-nums">{p.times_in_function} {p.times_in_function === 1 ? "vez" : "vezes"}</dd>
                    {p.training_total > 0 && <><dt className="text-muted-foreground">Treinamento</dt><dd className="font-semibold">{p.training_ack}/{p.training_total} ciente</dd></>}
                    {(p.checked_in_at || p.arrived_at) && <><dt className="text-muted-foreground">Chegar até · chegou / entrou / saiu</dt><dd className="font-semibold tabular-nums">{fmtTime(p.starts_at)} · {p.arrived_at ? fmtTime(p.arrived_at) : "—"} / {p.checked_in_at ? fmtTime(p.checked_in_at) : "—"} / {p.checked_out_at ? fmtTime(p.checked_out_at) : "—"}</dd></>}
                    {p.travel_city && <><dt className="text-muted-foreground">Outra cidade</dt><dd className="font-semibold">vai estar em {p.travel_city}{p.distance_km != null ? ` (~${Math.round(Number(p.distance_km))} km)` : ""}</dd></>}
                  </dl>
                  {p.exit_note && <p className="mt-2 rounded-lg bg-muted px-2 py-1 text-xs">Motivo da saída: {p.exit_note}</p>}
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <section className="space-y-3">
        <h2 className="text-lg font-extrabold">Candidaturas ({people.length})</h2>
        {!people.length ? <p className="text-sm text-muted-foreground">Ninguém se candidatou ainda.</p> : (
          <ul className="divide-y rounded-2xl border bg-card shadow-card">
            {people.map((a) => {
              const s = applicantStatus(a);
              return (
                <li key={a.id} className="space-y-2 p-3">
                  <div className="flex items-start gap-3">
                    <PersonPhoto path={a.avatar_url} name={a.name} className="size-10 shrink-0" />
                    <span className="min-w-0 flex-1">
                      <span className="block break-words font-semibold leading-tight">{a.name}</span>
                      <span className="block text-xs text-muted-foreground">{a.role ?? "—"} · candidatou {fmtTime(a.applied_at)}{a.travel_city ? ` · vai estar em ${a.travel_city}` : ""}{a.profile_status && a.profile_status !== "approved" ? " · cadastro em análise" : ""}</span>
                    </span>
                    <span className="flex shrink-0 items-center gap-1 text-sm font-semibold"><Star className="size-4 fill-cta text-cta" />{a.rating != null ? String(Number(a.rating).toFixed(1)).replace(".", ",") : "—"}</span>
                  </div>
                  <div className="ml-[52px] flex flex-wrap gap-1.5">
                    <span className={cn("rounded-md px-1.5 py-0.5 text-xs font-bold", TONE[s.tone])}>{s.text}</span>
                    {!a.has_function && <span className="rounded-md bg-destructive/10 px-1.5 py-0.5 text-xs font-bold text-destructive">Sem a função</span>}
                    {a.historyText && <span className="rounded-md bg-cta-soft px-1.5 py-0.5 text-xs font-bold text-cta-ink">{a.historyText}</span>}
                  </div>
                  {a.earlier.length > 0 && (
                    <details className="ml-[52px] text-xs text-muted-foreground">
                      <summary className="cursor-pointer">Ver histórico</summary>
                      <ul className="mt-1 space-y-0.5">
                        {[...a.earlier, a].map((t) => <li key={t.id}>{fmtTime(t.applied_at)} · {t.role ?? "—"} · {tryLabel(t)}</li>)}
                      </ul>
                    </details>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <AdminRecados jobId={id} />
    </div>
  );
}

/** Recados of the event, for complaints (admin_job_messages). Collapsed by default. */
function AdminRecados({ jobId }: { jobId: string }) {
  const q = useQuery({
    queryKey: ["admin-job-messages", jobId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_job_messages", { _job: jobId });
      if (error) throw error;
      return data ?? [];
    },
  });
  if (!q.data?.length) return null;
  return (
    <details className="rounded-2xl border bg-card p-4 shadow-card">
      <summary className="cursor-pointer font-extrabold">Recados enviados ({q.data.length})</summary>
      <ul className="mt-3 divide-y text-sm">
        {q.data.map((m) => (
          <li key={m.id} className="py-2">
            <p className="text-xs text-muted-foreground">{fmtDate(m.created_at)} {fmtTime(m.created_at)} · {m.sender_name ?? "Empresa"} → {m.full_name ?? "Profissional"}{m.priority === "urgente" ? " · URGENTE" : ""}{m.kind === "equipe" ? " · para a equipe" : ""}</p>
            <p>{m.place ? `Local: ${m.place} · ` : ""}{m.body}</p>
            <p className="text-xs text-muted-foreground">{m.read_at ? `Lido ${fmtTime(m.read_at)}` : "Não lido"}{m.response ? ` · Resposta: ${m.response}${m.response_note ? ` (${m.response_note})` : ""}` : ""}</p>
          </li>
        ))}
      </ul>
    </details>
  );
}

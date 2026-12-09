import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { ShieldAlert } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState, PageHeader, Spinner } from "@/components/gj";
import { errMsg, fmtDate, fmtTime } from "@/lib/format";
import { DECISION_LABEL, INCIDENT_STATUS_LABEL, replyLeft } from "@/lib/incidents";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/admin/ocorrencias")({
  head: () => ({ meta: [{ title: "Ocorrências — GiraJob" }] }),
  component: Incidents,
});

const FILTERS = [
  { key: null, label: "Em aberto" },
  { key: "aberta", label: "Com resposta" },
  { key: "aguarda_resposta", label: "Aguardando resposta" },
  { key: "resolvida", label: "Decididas" },
  { key: "todas", label: "Tudo, com elogios" },
] as const;

function Incidents() {
  const qc = useQueryClient();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]["key"]>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [days, setDays] = useState("7");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const list = useQuery({
    queryKey: ["admin-incidents", filter],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_incidents", filter ? { _status: filter } : {});
      if (error) throw error;
      return data;
    },
  });
  const rows = list.data ?? [];
  const cur = rows.find((r) => r.id === picked) ?? rows[0];

  async function decide(decision: "arquivar" | "advertir" | "suspender" | "bloquear") {
    if (!cur) return;
    if (decision === "bloquear" && !window.confirm(cur.against === "empresa" ? `Bloquear a empresa ${cur.company_name}? Ela não poderá publicar vagas.` : `Bloquear a conta de ${cur.professional_name}?`)) return;
    setBusy(true);
    const { error } = await supabase.rpc("resolve_incident", {
      _incident: cur.id, _decision: decision, ...(decision === "suspender" ? { _days: Number(days) } : {}), ...(note.trim() ? { _note: note } : {}),
    });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success("Decisão registrada. Os dois lados foram avisados.");
    setNote(""); setPicked(null);
    qc.invalidateQueries({ queryKey: ["admin-incidents"] });
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Ocorrências" subtitle="O que empresas e profissionais registraram. O outro lado tem 48 h para responder; depois disso você pode decidir mesmo sem resposta." />
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filtro">
        {FILTERS.map((f) => (
          <button key={f.label} role="tab" aria-selected={filter === f.key} type="button" onClick={() => { setFilter(f.key); setPicked(null); }}
            className={cn("min-h-9 rounded-full border px-3 text-sm font-semibold", filter === f.key ? "border-foreground bg-foreground text-background" : "bg-card")}>{f.label}</button>
        ))}
      </div>
      {list.isLoading ? <Spinner /> : list.isError ? <p role="alert" className="text-sm text-destructive">Não foi possível carregar.</p> : !rows.length ? (
        <EmptyState icon={ShieldAlert} title="Nada por aqui" text="Nenhuma ocorrência neste filtro." />
      ) : (
        <div className="grid gap-4 lg:grid-cols-[320px_1fr]">
          <ul className="max-h-[70vh] space-y-2 overflow-y-auto pr-1">
            {rows.map((r) => (
              <li key={r.id}>
                <button type="button" onClick={() => setPicked(r.id)} aria-current={cur?.id === r.id}
                  className={cn("w-full rounded-2xl border-2 bg-card p-3 text-left shadow-card", cur?.id === r.id ? "border-primary" : "border-transparent")}>
                  <div className="flex items-center justify-between gap-2">
                    <strong className="truncate">{r.against === "empresa" ? r.company_name : r.professional_name}</strong>
                    <span className="shrink-0 text-xs text-muted-foreground">{fmtDate(r.created_at)}</span>
                  </div>
                  <div className="truncate text-sm text-muted-foreground">{r.job_title}</div>
                  <div className="mt-1 text-xs font-bold">
                    {r.kind === "elogio" ? <span className="text-success">Elogio</span>
                      : r.status === "resolvida" ? DECISION_LABEL[r.decision ?? ""]
                      : <span className={r.status === "aberta" ? "text-primary" : "text-cta-ink"}>{INCIDENT_STATUS_LABEL[r.status]}{r.status === "aguarda_resposta" ? ` · ${replyLeft(r.reply_deadline)?.replace(", mas ainda dá para responder", "") ?? ""}` : ""}</span>}
                  </div>
                </button>
              </li>
            ))}
          </ul>
          {cur && (
            <article className="space-y-4 rounded-2xl border bg-card p-5 shadow-card">
              <header>
                <h2 className="text-xl font-extrabold">{cur.job_title}</h2>
                <p className="text-sm text-muted-foreground">{fmtDate(cur.starts_at)} · {cur.company_name} · {cur.professional_name}</p>
              </header>
              <div className="grid gap-3 md:grid-cols-2">
                <div className="rounded-xl bg-destructive-soft/60 p-4">
                  <div className="text-xs font-extrabold uppercase tracking-wide">{cur.against === "profissional" ? "A empresa relatou" : "O profissional relatou"}</div>
                  <p className="mt-1 whitespace-pre-line text-sm">{cur.report}</p>
                </div>
                <div className="rounded-xl bg-muted p-4">
                  <div className="text-xs font-extrabold uppercase tracking-wide">{cur.against === "profissional" ? "O profissional respondeu" : "A empresa respondeu"}</div>
                  <p className="mt-1 whitespace-pre-line text-sm">{cur.reply ?? (cur.kind === "elogio" ? "—" : `Ainda sem resposta (${replyLeft(cur.reply_deadline) ?? ""}).`)}</p>
                </div>
              </div>
              <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                <div><dt className="text-muted-foreground">Check-in</dt><dd className="font-semibold">{cur.checked_in_at ? `${fmtTime(cur.checked_in_at)}${cur.entry_method === "portaria" ? " · portaria" : ""}` : "Sem entrada"}{cur.checked_out_at ? ` → ${fmtTime(cur.checked_out_at)}` : ""}</dd></div>
                <div><dt className="text-muted-foreground">Eventos do profissional</dt><dd className="font-semibold">{cur.pro_jobs}</dd></div>
                <div><dt className="text-muted-foreground">Ocorrências · elogios</dt><dd className="font-semibold">{cur.pro_incidents} · {cur.pro_compliments}</dd></div>
                <div><dt className="text-muted-foreground">Ocorrências da empresa</dt><dd className="font-semibold">{cur.company_incidents}</dd></div>
              </dl>
              {cur.entry_reason && <p className="text-sm text-muted-foreground">Motivo da portaria: {cur.entry_reason}</p>}
              {(cur.suspended_until || cur.pro_status === "blocked") && (
                <p className="rounded-xl bg-warning-soft px-3 py-2 text-sm font-semibold">{cur.pro_status === "blocked" ? "Conta do profissional bloqueada." : `Profissional suspenso até ${fmtDate(cur.suspended_until!)}.`}</p>
              )}
              {cur.kind === "ocorrencia" && cur.status !== "resolvida" ? (
                <div className="space-y-3 border-t pt-4">
                  <Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={1000} placeholder="Observação para os dois lados (opcional)" aria-label="Observação" />
                  <div className="flex flex-wrap items-center gap-2">
                    <Button variant="outline" disabled={busy} onClick={() => void decide("arquivar")}>Arquivar</Button>
                    <Button variant="outline" disabled={busy} onClick={() => void decide("advertir")}>Advertir</Button>
                    {cur.against === "profissional" && (
                      <span className="flex items-center gap-1.5">
                        <Button variant="secondary" disabled={busy || !(Number(days) >= 1 && Number(days) <= 365)} onClick={() => void decide("suspender")}>Suspender por</Button>
                        <Input value={days} onChange={(e) => setDays(e.target.value)} inputMode="numeric" className="h-9 w-16" aria-label="Dias de suspensão" />
                        <span className="text-sm">dias</span>
                      </span>
                    )}
                    <Button variant="destructive" disabled={busy} onClick={() => void decide("bloquear")}>{cur.against === "empresa" ? "Bloquear empresa" : "Bloquear conta"}</Button>
                  </div>
                </div>
              ) : cur.kind === "ocorrencia" ? (
                <p className="border-t pt-4 text-sm">Decisão: <strong>{DECISION_LABEL[cur.decision ?? ""]}{cur.suspend_days ? ` (${cur.suspend_days} dias)` : ""}</strong>{cur.decided_at ? ` em ${fmtDate(cur.decided_at)}` : ""}{cur.decision_note ? ` · ${cur.decision_note}` : ""}</p>
              ) : null}
            </article>
          )}
        </div>
      )}
    </div>
  );
}

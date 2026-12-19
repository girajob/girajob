import { BUSINESS_CHOICES, EVENT_CHOICES, PEOPLE_CHOICES } from "@/lib/plan-advice";
import { looksLikeWorker, SwitchToProButton } from "@/components/switch-to-pro";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { cnpjActive, fetchCnpj } from "@/lib/br-lookup";
import { useState } from "react";
import { Building2, CheckCircle2, Clock, XCircle } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { EmptyState, PageHeader, Spinner } from "@/components/gj";
import { errMsg, fmtDate } from "@/lib/format";
import { reviewFlags } from "@/lib/job-approval";
import { docKindOf, docLabel } from "@/lib/masks";

export const Route = createFileRoute("/_authenticated/admin/empresas")({
  head: () => ({ meta: [{ title: "Empresas para aprovar — GiraJob" }] }),
  component: CompanyReview,
});

const REASONS = ["CNPJ ou CPF não confere com o nome informado.", "Faltam dados: endereço completo e telefone.", "Não conseguimos confirmar a empresa. Fale com a GiraJob."];

function CompanyReview() {
  const qc = useQueryClient();
  const [rejecting, setRejecting] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ["admin-companies-review"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_companies_for_review");
      if (error) throw error;
      return data;
    },
    refetchInterval: 60_000,
  });
  const planReqs = useQuery({
    queryKey: ["admin-plan-requests"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_plan_requests");
      if (error) return new Map<string, string>();
      return new Map((data ?? []).map((r) => [r.company_id, r.plan_name]));
    },
  });

  const ids = (q.data ?? []).map((c) => c.company_id);
  const sizes = useQuery({
    queryKey: ["admin-company-sizes", ids.join(",")],
    enabled: ids.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_company_sizes", { _ids: ids });
      if (error) return new Map<string, string>();
      return new Map((data ?? []).map((r) => [r.company_id, sizeText(r.events_per_month, r.people_per_event, r.business)]));
    },
  });

  async function decide(id: string, approve: boolean) {
    setBusy(id);
    const { error } = await supabase.rpc("admin_review_company", { _company: id, _approve: approve, ...(approve ? {} : { _reason: reason.trim() }) });
    setBusy(null);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(approve ? "Empresa aprovada. Ela já pode publicar (as vagas seguem para análise)." : "Cadastro recusado. A empresa recebeu o motivo.");
    setRejecting(null); setReason("");
    void qc.invalidateQueries({ queryKey: ["admin-companies-review"] });
    void qc.invalidateQueries({ queryKey: ["admin-nav-counts"] });
  }

  const rows = q.data ?? [];
  return (
    <div className="space-y-6">
      <PageHeader title="Empresas para aprovar" subtitle="Empresas que se cadastraram sozinhas. Até serem aprovadas, montam vagas só em rascunho. Cadastros feitos por vendedor já entram aprovados." />
      {q.isLoading ? <Spinner /> : q.isError ? <p role="alert" className="text-destructive">Não foi possível carregar a fila.</p> : !rows.length ? (
        <EmptyState icon={Building2} title="Nenhuma empresa esperando" text="Quando uma empresa nova se cadastrar, ela aparece aqui." />
      ) : (
        <ul className="space-y-3">
          {rows.map((c) => {
            const waited = reviewFlags(new Date(Date.now() + 7 * 86400_000).toISOString(), c.submitted_at).waited;
            return (
              <li key={c.company_id} className="space-y-3 rounded-2xl border bg-card p-4 shadow-card">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="text-lg font-extrabold">{c.name}</p>
                    {sizes.data?.get(c.company_id) && <p className="text-sm text-muted-foreground">{sizes.data.get(c.company_id)}</p>}
                    {planReqs.data?.get(c.company_id) && <p className="text-sm font-semibold text-primary">Plano escolhido: {planReqs.data.get(c.company_id)} (começa ao aprovar)</p>}
                    <p className="text-sm"><strong>{docLabel(c.document)}</strong>{docKindOf(c.document) === "cpf" && c.document ? " · pessoa física" : ""}</p>
                    {docKindOf(c.document) === "cnpj" && c.document && <CnpjStatus cnpj={c.document} name={c.name} />}
                    {looksLikeWorker(c.document, Number(c.drafts ?? 0)) && (
                      <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl bg-cta-soft p-2 text-sm">
                        <span className="font-bold text-cta-ink">Pode ser profissional</span>
                        <span className="text-cta-ink">sem CNPJ e sem vaga. Se for, mude a conta:</span>
                        <SwitchToProButton companyId={c.company_id} name={c.owner_name} />
                      </div>
                    )}
                  </div>
                  <span className="flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-xs font-bold text-muted-foreground"><Clock className="size-3.5" /> Enviado {waited}</span>
                </div>
                <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
                  <div><dt className="inline text-muted-foreground">Responsável: </dt><dd className="inline">{c.owner_name ?? "—"}</dd></div>
                  <div><dt className="inline text-muted-foreground">E-mail: </dt><dd className="inline">{c.owner_email ?? "—"}</dd></div>
                  <div><dt className="inline text-muted-foreground">Telefone: </dt><dd className="inline">{c.phone || c.owner_phone || "—"}</dd></div>
                  <div><dt className="inline text-muted-foreground">Cidade: </dt><dd className="inline">{c.city ? `${c.city}/${c.state}` : "—"}</dd></div>
                  <div className="sm:col-span-2"><dt className="inline text-muted-foreground">Endereço: </dt><dd className="inline">{c.address ?? "—"}</dd></div>
                  <div><dt className="inline text-muted-foreground">Cadastrada em: </dt><dd className="inline">{fmtDate(c.created_at)}</dd></div>
                  <div><dt className="inline text-muted-foreground">Vagas em rascunho: </dt><dd className="inline">{c.drafts}</dd></div>
                </dl>
                {c.description && <p className="whitespace-pre-line text-sm text-muted-foreground">{c.description}</p>}
                {rejecting === c.company_id ? (
                  <div className="space-y-2 rounded-xl bg-muted p-3">
                    <p className="text-sm font-semibold">Motivo da recusa (a empresa vai ler)</p>
                    <div className="flex flex-wrap gap-1.5">
                      {REASONS.map((r) => <button key={r} type="button" onClick={() => setReason(r)} className="rounded-full border bg-background px-2.5 py-1 text-xs">{r}</button>)}
                    </div>
                    <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} placeholder="Explique o que a empresa precisa corrigir" />
                    <div className="flex gap-2">
                      <Button variant="destructive" size="sm" disabled={busy === c.company_id || !reason.trim()} onClick={() => decide(c.company_id, false)}><XCircle /> Recusar cadastro</Button>
                      <Button variant="ghost" size="sm" onClick={() => { setRejecting(null); setReason(""); }}>Cancelar</Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <Button variant="cta" size="sm" disabled={busy === c.company_id} onClick={() => decide(c.company_id, true)}><CheckCircle2 /> Aprovar empresa</Button>
                    <Button variant="outline" size="sm" disabled={busy === c.company_id} onClick={() => { setRejecting(c.company_id); setReason(""); }}><XCircle /> Recusar</Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Live look at the Receita data (BrasilAPI): situation and legal name, so approving is one click when it matches. */
function CnpjStatus({ cnpj, name }: { cnpj: string; name: string }) {
  const q = useQuery({ queryKey: ["cnpj-status", cnpj], staleTime: 3600_000, queryFn: () => fetchCnpj(cnpj) });
  if (q.isLoading) return <p className="text-xs text-muted-foreground">Consultando a Receita…</p>;
  const d = q.data;
  if (!d) return <p className="mt-1 rounded-lg bg-muted px-2 py-1 text-xs font-bold text-muted-foreground">Não foi possível consultar o CNPJ agora: confira no site da Receita</p>;
  const active = cnpjActive(d.situacao);
  return (
    <div className={`mt-1 rounded-lg px-2 py-1 text-xs ${active ? "bg-success-soft text-success" : "bg-destructive/10 text-destructive"}`}>
      <p className="font-bold">Receita: {d.situacao || "situação não informada"}{d.abertura ? ` · aberta em ${d.abertura.split("-").reverse().join("/")}` : ""}</p>
      <p className="text-foreground/80">{d.razao_social}{d.nome_fantasia && d.nome_fantasia !== name ? ` · ${d.nome_fantasia}` : ""} · {d.municipio}/{d.uf}</p>
    </div>
  );
}

/** "Bar ou restaurante · 4 a 6 eventos/mês · 11 a 30 pessoas por evento" from the sign-up answers. */
function sizeText(events: number, people: number, business: string | null): string {
  const ev = EVENT_CHOICES.find((c) => c.value === events)?.label ?? String(events);
  const pp = PEOPLE_CHOICES.find((c) => c.value === people)?.label.toLowerCase() ?? String(people);
  const biz = BUSINESS_CHOICES.find((c) => c.value === business)?.label;
  return [biz, `${ev} eventos/mês`, `${pp} pessoas por evento`].filter(Boolean).join(" · ");
}

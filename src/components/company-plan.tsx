import { PlanAdvisor, usePlanAdvice } from "@/components/plan-advisor";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { useCallback, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { PixPayDialog } from "@/components/pix-pay";
import { PackagesPublishNote, PackagesSummary, usePackages } from "@/components/person-packages";
import { startCompanyPix } from "@/lib/mercadopago.functions";
import { CheckCircle2, Copy, CreditCard, Info, QrCode, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { brl, errMsg, fmtDate } from "@/lib/format";
import { pixCopyPaste } from "@/lib/pix";
import { chargeLabel, chargeText, lockNote, nextEventNote, planSummary, type PlanStatus } from "@/lib/billing";
import { useCan, useMe } from "@/lib/session";

export const planStatusQuery = (companyId: string) => ({
  queryKey: ["company-plan", companyId],
  queryFn: async () => {
    const { data, error } = await supabase.rpc("company_plan_status", { _company: companyId });
    if (error) throw error;
    return data as unknown as PlanStatus;
  },
});

/** One-line note shown before publishing: what this event uses (plan, extra or single credit). */
export function PublishPlanNote({ companyId }: { companyId: string }) {
  const q = useQuery({ ...planStatusQuery(companyId), enabled: !!companyId });
  const pk = usePackages(companyId);
  const first = useQuery({
    queryKey: ["company-first-payment", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("company_first_payment", { _company: companyId });
      if (error) throw error;
      return data as unknown as { due: boolean; amount?: number; description?: string };
    },
  });
  if (first.data?.due) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-cta-soft p-3 text-sm font-semibold text-cta-ink">
        <span className="flex items-start gap-2"><Info className="mt-0.5 size-4 shrink-0" /> Para publicar, pague a primeira mensalidade do seu plano ({brl(Number(first.data.amount ?? 0))}). É por Pix e libera na hora. Você pode salvar a vaga como rascunho enquanto isso.</span>
        <Button asChild size="sm" variant="cta"><Link to="/contratante/plano">Pagar agora</Link></Button>
      </div>
    );
  }
  if (pk.data?.on) return <PackagesPublishNote companyId={companyId} />;
  if (!q.data) return null;
  const note = nextEventNote(q.data);
  return (
    <p
      className={`flex items-start gap-2 rounded-xl p-3 text-sm ${note.ok ? "bg-muted text-muted-foreground" : "bg-cta-soft font-semibold text-cta-ink"}`}
    >
      <Info className="mt-0.5 size-4 shrink-0" /> {note.text}
    </p>
  );
}

/** Financeiro: the company's plan, usage, single-event credits and charges to pay by Pix. */
export function CompanyPlanCard({ companyId }: { companyId: string }) {
  const qc = useQueryClient();
  const { data: me } = useMe();
  const owner = useCan("dono");
  const q = useQuery({ ...planStatusQuery(companyId), enabled: !!companyId });
  const [choosing, setChoosing] = useState(false);
  const planReq = useQuery({ ...planRequestQuery(companyId), enabled: !!companyId });
  const pk = usePackages(companyId);
  const [buying, setBuying] = useState(false);
  const [paying, setPaying] = useState<{ id: string; label: string } | null>(null);
  const startCompany = useServerFn(startCompanyPix);
  const payingId = paying?.id;
  const startPix = useCallback(
    () => startCompany({ data: { payment: payingId! } }),
    [startCompany, payingId],
  );
  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ["company-plan", companyId] });
    void qc.invalidateQueries({ queryKey: ["company-finance"] });
  };
  const report = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.rpc("report_billing_paid", { _payment: id });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(
        "Avisamos a GiraJob. Assim que o Pix for conferido, você recebe a confirmação.",
      );
      refresh();
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  const cancel = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.rpc("cancel_single_events", { _payment: id });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Compra cancelada");
      refresh();
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  if (!q.data) return null;
  const s = q.data;
  const lock = lockNote(s.locked_until);
  const requested = s.kind === "nenhum" ? planReq.data : null;
  return (
    <section
      aria-labelledby="plano-titulo"
      className="space-y-4 rounded-2xl border bg-card p-5 shadow-card"
    >
      {pk.data?.on ? <PackagesSummary companyId={companyId} /> : (<>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
            Seu plano
          </p>
          <h2 id="plano-titulo" className="text-xl font-extrabold">
            {s.plan_name}
          </h2>
          <p className="text-sm text-muted-foreground">
            {planSummary(s)}
            {s.kind === "mensal" && s.due_day ? ` · vence todo dia ${s.due_day}` : ""}
          </p>
          {requested && (
            <p className="mt-1 text-sm font-semibold text-primary">
              Escolhido: {requested.name}. Começa quando a GiraJob aprovar o seu cadastro.
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {owner && !!s.plans.length && (
            <Button variant="outline" size="sm" onClick={() => setChoosing(true)}>
              <Sparkles /> {s.kind === "mensal" ? "Trocar de plano" : "Ver planos"}
            </Button>
          )}
          {s.kind !== "cortesia" && !!s.avulsa_price && (
            <Button variant="cta" size="sm" onClick={() => setBuying(true)}>
              <CreditCard /> Comprar publicação avulsa
            </Button>
          )}
        </div>
      </div>
      {s.kind === "mensal" && (
        <div>
          <div className="mb-1 flex justify-between text-sm font-semibold">
            <span>{s.unit === "contratacoes" ? "Pessoas que entraram neste período" : "Eventos neste mês"}</span>
            <span>
              {s.used} de {s.unit === "contratacoes" && Number(s.events) === 0 ? "—" : s.events}
            </span>
          </div>
          <Progress value={Math.min(100, (Number(s.used) / Math.max(1, Number(s.events))) * 100)} />
          <p className="mt-1 text-xs text-muted-foreground">
            Período de {fmtDate(s.period_start!)} a{" "}
            {fmtDate(new Date(new Date(s.period_end!).getTime() - 86400_000))}.{" "}
            {s.unit === "contratacoes"
              ? `Conta quem entrou no evento (quem faltou não conta). Cada pessoa além do plano custa ${brl(s.extra_price ?? 0)}, cobrada no fim de cada evento, com 5 dias para pagar. Subindo de plano antes do evento acabar, o novo limite já vale.`
              : `Depois do limite, cada evento custa ${brl(s.extra_price ?? 0)}.`}
          </p>
        </div>
      )}
      {Number(s.credits) > 0 && (
        <p className="flex items-center gap-2 text-sm font-semibold text-primary">
          <CheckCircle2 className="size-4" /> {s.credits}{" "}
          {Number(s.credits) === 1 ? "publicação avulsa disponível" : "publicações avulsas disponíveis"} para
          publicar
        </p>
      )}
      {s.kind === "nenhum" && (
        <p className="rounded-xl bg-cta-soft p-3 text-sm font-semibold text-cta-ink">
          Você ainda não tem plano. Para publicar, escolha um plano{s.avulsa_price ? " ou compre uma publicação avulsa" : ""}.
        </p>
      )}
      {lock && <p className="text-xs text-muted-foreground">{lock}</p>}
      </>)}

      {!!s.open.length && (
        <div className="space-y-2">
          <p className="font-bold">A pagar para a GiraJob</p>
          {s.open.map((c) => {
            const code = s.pix_key
              ? pixCopyPaste({
                  key: s.pix_key,
                  name: "GiraJob",
                  city: null,
                  amount: Number(c.amount),
                  txid: c.reference,
                })
              : null;
            return (
              <div key={c.id} className="space-y-3 rounded-xl border p-3">
                <div className="flex items-start gap-3">
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">
                      {chargeLabel(c.kind, c.description) ?? "Cobrança GiraJob"}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {[
                        chargeText(c.description),
                        c.due_date ? `vence ${fmtDate(c.due_date)}` : null,
                        `ref. ${c.reference}`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                      {c.reported_at ? " · você avisou que pagou" : ""}
                    </span>
                  </span>
                  <strong className="shrink-0 whitespace-nowrap">{brl(c.amount)}</strong>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="cta"
                    onClick={() =>
                      setPaying({
                        id: c.id,
                        label: [chargeLabel(c.kind, c.description), chargeText(c.description)].filter(Boolean).join(": ") || "Cobrança GiraJob",
                      })
                    }
                  >
                    <QrCode /> Pagar com Pix
                  </Button>
                  {code && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={async () => {
                        try {
                          await navigator.clipboard.writeText(code);
                          toast.success("Pix copia e cola copiado");
                        } catch {
                          toast.info(code);
                        }
                      }}
                    >
                      <Copy /> Pix manual
                    </Button>
                  )}
                  {!c.reported_at && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={report.isPending}
                      onClick={() => report.mutate(c.id)}
                    >
                      Já paguei
                    </Button>
                  )}
                  {c.kind === "vaga_avulsa" && !c.reported_at && (
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={cancel.isPending}
                      onClick={() => cancel.mutate(c.id)}
                    >
                      Cancelar
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
          {!s.pix_key && (
            <p className="text-xs text-muted-foreground">
              A chave Pix da GiraJob ainda não foi configurada. Fale com a GiraJob.
            </p>
          )}
        </div>
      )}
      {paying && (
        <PixPayDialog
          title={paying.label}
          start={startPix}
          onPaid={refresh}
          onClose={() => setPaying(null)}
        />
      )}
      {choosing && (
        <ChoosePlanDialog
          s={s}
          companyId={companyId}
          onClose={() => setChoosing(false)}
          onDone={refresh}
        />
      )}
      {buying && (
        <BuyDialog
          s={s}
          companyId={companyId}
          onClose={() => setBuying(false)}
          onDone={refresh}
          name={me?.company?.name ?? ""}
        />
      )}
    </section>
  );
}

function ChoosePlanDialog({
  s,
  companyId,
  onClose,
  onDone,
}: {
  s: PlanStatus;
  companyId: string;
  onClose: () => void;
  onDone: () => void;
}) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Planos da GiraJob</DialogTitle>
          <DialogDescription>
            O plano começa hoje e a mensalidade vence todo mês neste mesmo dia.{" "}
            {lockNote(s.locked_until) ?? ""}
          </DialogDescription>
        </DialogHeader>
        <PlanOptions s={s} companyId={companyId} onChosen={() => { onDone(); onClose(); }} />
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Fechar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export const planRequestQuery = (companyId: string) => ({
  queryKey: ["company-plan-request", companyId],
  queryFn: async () => {
    const { data, error } = await supabase.rpc("my_plan_request", { _company: companyId });
    if (error) return null;
    return data as unknown as { plan_id: string; name: string; requested_at: string } | null;
  },
});

/** The plans the company can pick. While the sign-up is in review the choice is kept and starts on approval. */
export function PlanOptions({ s, companyId, onChosen }: { s: PlanStatus; companyId: string; onChosen?: () => void }) {
  const qc = useQueryClient();
  const { data: me } = useMe();
  const pending = me?.company?.approval !== "aprovada";
  const req = useQuery({ ...planRequestQuery(companyId), enabled: !!companyId });
  const [busy, setBusy] = useState<string | null>(null);
  const { size, advice } = usePlanAdvice(companyId, s.plans);
  const owner = !!me?.isOwner;
  async function choose(id: string) {
    setBusy(id);
    const { error } = await supabase.rpc("choose_plan", { _company: companyId, _plan: id });
    setBusy(null);
    if (error) {
      toast.error(errMsg(error));
      return;
    }
    toast.success(pending ? "Plano escolhido. Ele começa quando a GiraJob aprovar o seu cadastro." : "Plano escolhido. Pague a primeira mensalidade por Pix para liberar a publicação.");
    void qc.invalidateQueries({ queryKey: ["company-first-payment", companyId] });
    void qc.invalidateQueries({ queryKey: ["company-first-steps", companyId] });
    void qc.invalidateQueries({ queryKey: ["company-plan", companyId] });
    void qc.invalidateQueries({ queryKey: ["company-plan-request", companyId] });
    onChosen?.();
  }
  if (!s.plans.length) return <p className="text-sm text-muted-foreground">Os planos ainda não estão disponíveis. A GiraJob vai falar com você.</p>;
  const plans = advice?.best ? [...s.plans].sort((a, b) => (a.id === advice.best ? -1 : b.id === advice.best ? 1 : 0)) : s.plans;
  return (
    <div className="space-y-3">
    <PlanAdvisor companyId={companyId} plans={s.plans} owner={owner} size={size} advice={advice} />
    <ul className="space-y-2">
      {plans.map((p) => {
        const current = pending ? req.data?.plan_id === p.id : p.id === s.plan_id;
        const est = advice?.costs.get(p.id);
        const best = advice?.best === p.id;
        return (
          <li key={p.id} className={`rounded-2xl border p-4 ${current ? "border-primary bg-primary-soft/40" : best ? "border-2 border-cta" : ""}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                {best && <span className="mb-1 inline-block rounded-full bg-cta px-2 py-0.5 text-xs font-bold text-cta-foreground">Recomendado para você</span>}
                <p className="font-extrabold">{p.name}</p>
                <p className="text-sm">{planSummary(p)}</p>
                {est && <p className="text-xs font-semibold text-muted-foreground">Para o seu tamanho: cerca de {brl(est.month)}/mês · {brl(est.perEvent)} por evento</p>}
                {p.min_months > 0 && (
                  <p className="text-xs text-muted-foreground">
                    Fidelidade de {p.min_months} {p.min_months === 1 ? "mês" : "meses"}
                  </p>
                )}
                {p.description && <p className="text-xs text-muted-foreground">{p.description}</p>}
              </div>
              {current ? (
                <span className="text-sm font-bold text-primary">{pending ? "Escolhido" : "Seu plano"}</span>
              ) : (
                <Button size="sm" variant="cta" disabled={!!busy} onClick={() => void choose(p.id)}>
                  {busy === p.id ? "Salvando…" : "Escolher"}
                </Button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
    </div>
  );
}

/** Company home: nudge to pick a plan, or the plan picked while the sign-up is in review. */
export function PlanNudge({ companyId }: { companyId: string }) {
  const owner = useCan("dono");
  const q = useQuery({ ...planStatusQuery(companyId), enabled: !!companyId && owner });
  const req = useQuery({ ...planRequestQuery(companyId), enabled: !!companyId && owner });
  const pk = usePackages(owner ? companyId : undefined);
  if (pk.data?.on) {
    if (!owner || pk.data.total > 0 || pk.data.lots.length) return null;
    return (
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-primary/30 bg-primary-soft/40 p-4">
        <div>
          <p className="font-extrabold">Pacotes de pessoas</p>
          <p className="text-sm text-muted-foreground">Você paga só por quem entrar nos seus eventos. Com um pacote, cada pessoa sai mais barato. Sem pacote, é {brl(pk.data.extra_price)} por pessoa, cobrado depois do evento.</p>
        </div>
        <Button asChild variant="cta"><Link to="/contratante/plano"><Sparkles /> Ver pacotes</Link></Button>
      </div>
    );
  }
  if (!owner || !q.data || q.data.kind !== "nenhum") return null;
  if (req.data) {
    return (
      <p className="flex items-start gap-2 rounded-2xl border bg-card p-4 text-sm shadow-card">
        <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" />
        <span>Plano escolhido: <strong>{req.data.name}</strong>. Ele começa quando a GiraJob aprovar o seu cadastro. <Link to="/contratante/plano" className="font-semibold text-primary underline">Trocar</Link></span>
      </p>
    );
  }
  if (!q.data.plans.length) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-primary/30 bg-primary-soft/40 p-4">
      <div>
        <p className="font-extrabold">Escolha o seu plano</p>
        <p className="text-sm text-muted-foreground">Veja quanto custa por pessoa contratada e escolha o que combina com o seu movimento.</p>
      </div>
      <Button asChild variant="cta"><Link to="/contratante/plano"><Sparkles /> Ver planos</Link></Button>
    </div>
  );
}
function BuyDialog({
  s,
  companyId,
  onClose,
  onDone,
}: {
  s: PlanStatus;
  companyId: string;
  onClose: () => void;
  onDone: () => void;
  name: string;
}) {
  const [qty, setQty] = useState("1");
  const [busy, setBusy] = useState(false);
  const n = Math.max(1, Math.min(50, Number(qty) || 1));
  async function buy() {
    setBusy(true);
    const { error } = await supabase.rpc("buy_single_events", { _company: companyId, _qty: n });
    setBusy(false);
    if (error) {
      toast.error(errMsg(error));
      return;
    }
    toast.success("Compra criada. Pague pelo Pix e toque em Já paguei.");
    onDone();
    onClose();
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Comprar publicações avulsas</DialogTitle>
          <DialogDescription>
            Cada publicação avulsa permite publicar 1 evento. Elas ficam liberadas assim que a GiraJob
            confirmar o Pix.
          </DialogDescription>
        </DialogHeader>
        <div className="flex items-end gap-3">
          <label className="text-sm font-semibold">
            Quantidade
            <Input
              value={qty}
              onChange={(e) => setQty(e.target.value.replace(/\D/g, "").slice(0, 2))}
              inputMode="numeric"
              className="mt-1 w-24"
            />
          </label>
          <p className="pb-2 text-lg font-extrabold">{brl(n * Number(s.avulsa_price ?? 0))}</p>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="cta" disabled={busy} onClick={() => void buy()}>
            <CreditCard /> Gerar cobrança
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

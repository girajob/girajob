import { MascotPose } from "@/components/mascot-pose";
import { useCan } from "@/lib/session";
import { EXIT_LABEL } from "@/lib/early-exit";
import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { PixPayDialog } from "@/components/pix-pay";
import { CommissionsSummary } from "@/components/commissions-panel";
import { startCompanyPix } from "@/lib/mercadopago.functions";
import { CheckCircle2, ChevronDown, Copy, QrCode, Search, Wallet, XCircle } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { EmptyState, Field, PageHeader, Spinner } from "@/components/gj";
import { useMe } from "@/lib/session";
import { brl, errMsg, fmtDate, fmtTime } from "@/lib/format";
import { pixCopyPaste } from "@/lib/pix";
import {
  isPaid, matchesPayFilter, METHOD_LABEL, paidStamp, payTotals, PIX_TYPE_LABEL, workedHours,
  type PayBoard, type PayFilter, type PayMethod, type PayRow, isNoPay, isNoEntryUnpaid, isWorking } from "@/lib/payments";
import { cn } from "@/lib/utils";
import { PaymentThreadDialog } from "@/components/payment-thread";
import { doneByMonth, endedEarly, firstEvent, groupEvents, matchesEvent, payLine, type EventPay, type PayGroup } from "@/lib/payment-overview";

export const Route = createFileRoute("/_authenticated/contratante/pagamentos")({
  head: () => ({ meta: [{ title: "Pagamentos — GiraJob" }] }),
  component: Payments,
});

type Charge = { payment_id: string; amount: number; status: string; pix_key: string; boleto: string; reference: string };

const FILTERS: [PayFilter, string][] = [["todos", "Todos"], ["a_pagar", "A pagar"], ["pagos", "Pagos"], ["sem_entrada", "Sem entrada"]];
const METHODS: [PayMethod, string][] = [["pix", "Pix"], ["dinheiro", "Dinheiro no evento"], ["outro", "Outro"]];
const initials = (name: string) => name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? "").join("");
const money = (v: number) => (Number.isInteger(v) ? `R$ ${v.toLocaleString("pt-BR")}` : brl(v));

async function copy(text: string, done: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(done);
  } catch {
    toast.error("Não foi possível copiar");
  }
}

function Payments() {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const cid = me?.company?.id ?? "";
  const overview = useQuery({
    queryKey: ["payment-overview", cid],
    enabled: !!cid,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("company_payment_overview", { _company: cid });
      if (error) throw error;
      const ids = (data ?? []).map((e) => e.job_id);
      const closed = new Set<string>();
      if (ids.length) {
        const st = await supabase.from("jobs").select("id").in("id", ids).eq("status", "closed");
        for (const r of st.data ?? []) closed.add(r.id);
      }
      const paidBy = new Map<string, number>();
      const pa = await supabase.rpc("company_paid_by_job", { _company: cid });
      for (const r of pa.data ?? []) paidBy.set(r.job_id, Number(r.paid_amount));
      return (data ?? []).map((e) => ({ ...e, to_pay_amount: Number(e.to_pay_amount), closed: closed.has(e.job_id), paid_amount: paidBy.get(e.job_id) ?? 0 })) as EventPay[];
    },
  });
  const groups = useMemo(() => groupEvents(overview.data ?? []), [overview.data]);
  const [showDone, setShowDone] = useState(false);
  const [jobId, setJobId] = useState<string | null>(null);
  const [filter, setFilter] = useState<PayFilter>("todos");
  const [picked, setPicked] = useState<string[]>([]);
  const [marking, setMarking] = useState<PayRow[] | null>(null);
  const [undoing, setUndoing] = useState<PayRow | null>(null);

  useEffect(() => {
    if (!jobId && overview.data) setJobId(firstEvent(groups));
  }, [jobId, overview.data, groups]);

  // Opening a job brings its payment list up to date (and the GiraJob charge, when GiraJob pays): both calls are idempotent.
  const ev = overview.data?.find((e) => e.job_id === jobId);
  const ended = !ev || ev.closed || new Date(ev.ends_at).getTime() <= Date.now();
  const board = useQuery({
    queryKey: ["payment-board", jobId, ended],
    enabled: !!jobId,
    queryFn: async () => {
      const made = await supabase.rpc("generate_payment_list", { _job: jobId! });
      if (made.error) throw made.error;
      const { data, error } = await supabase.rpc("job_payment_board", { _job: jobId! });
      if (error) throw error;
      const b = data as unknown as PayBoard;
      let charge: Charge | null = null;
      if (b.payer === "girajob" && b.rows.length && ended) {
        const req = await supabase.rpc("request_payout", { _job: jobId! });
        if (req.error) throw req.error;
        const ins = await supabase.rpc("payment_instructions", { _payment: req.data });
        if (ins.error) throw ins.error;
        charge = ins.data as unknown as Charge;
      }
      return { ...b, charge };
    },
  });

  const refresh = () => {
    setPicked([]);
    qc.invalidateQueries({ queryKey: ["payment-board", jobId] });
    qc.invalidateQueries({ queryKey: ["my-payments"] });
    qc.invalidateQueries({ queryKey: ["payment-overview", cid] });
  };
  const choose = (id: string) => { setJobId(id); setPicked([]); setFilter("todos"); };

  // Bonuses given in "Vendas do evento" are paid together with the daily rate.
  const bookingIds = (board.data?.rows ?? []).map((r) => r.booking_id);
  const bonuses = useQuery({
    queryKey: ["payment-bonuses", jobId, bookingIds.join(",")],
    enabled: bookingIds.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase.from("booking_bonuses").select("booking_id, amount").in("booking_id", bookingIds);
      if (error) return new Map<string, number>();
      return new Map(data.map((b) => [b.booking_id, Number(b.amount)]));
    },
  });

  // "Não recebi" conversations: state per payment line.
  const paymentIds = (board.data?.rows ?? []).map((r) => r.payment_id).filter(Boolean) as string[];
  const disputes = useQuery({
    queryKey: ["payment-disputes", jobId, paymentIds.join(",")],
    enabled: paymentIds.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase.from("payments").select("id, dispute_status").in("id", paymentIds);
      if (error) return new Map<string, string | null>();
      return new Map(data.map((p) => [p.id, p.dispute_status]));
    },
  });
  const [thread, setThread] = useState<string | null>(null);

  const data = board.data;
  const rows: BonusRow[] = (data?.rows ?? []).map((r) => {
    const bonus = bonuses.data?.get(r.booking_id) ?? 0;
    return { ...r, daily: Number(r.gross), bonus, gross: Number(r.gross) + bonus, dispute: r.payment_id ? disputes.data?.get(r.payment_id) ?? null : null };
  });
  const direct = data?.payer !== "girajob";
  const totals = payTotals(rows, ended);
  const working = rows.filter((r) => isWorking(r, ended)).length;
  const shown = rows.filter((r) => matchesPayFilter(r, filter, ended));
  const pickedRows = rows.filter((r) => picked.includes(r.booking_id) && !isPaid(r) && !isNoPay(r) && !isNoEntryUnpaid(r) && !isWorking(r, ended));
  const pickedSum = pickedRows.reduce((s, r) => s + Number(r.gross), 0);
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  return (
    <div className="space-y-5">
      <PageHeader
        title="Pagamentos"
        subtitle={!data ? "Veja quem trabalhou em cada vaga e o que falta pagar."
          : direct ? "Sua empresa paga a equipe direto. Copie a chave de cada pessoa e marque quem já recebeu."
          : "Esta vaga é paga pela GiraJob: você faz um pagamento só e nós pagamos cada pessoa."}
      />
      {overview.isLoading ? <Spinner /> : !overview.data?.length ? (
        <EmptyState icon={Wallet} title="Nenhuma contratação ainda" text="Quando você contratar profissionais para uma vaga, ela aparece aqui." />
      ) : (
        <>
          <div className="space-y-3">
            <EventGroup title="A pagar" tone="pendente" list={groups.pendente} jobId={jobId} onPick={choose}
              empty="Nada pendente: todo mundo que trabalhou já foi pago." />
            {!!groups.proximo.length && <EventGroup title="Próximos e em andamento" tone="proximo" list={groups.proximo} jobId={jobId} onPick={choose} />}
            {!!groups.concluido.length && (
              <div>
                <button type="button" onClick={() => setShowDone(!showDone)} aria-expanded={showDone}
                  className="flex items-center gap-1.5 text-sm font-bold text-success">
                  <CheckCircle2 className="size-4" /> Concluídos ({groups.concluido.length}) · {brl(groups.concluido.reduce((t, e) => t + Number(e.paid_amount ?? 0), 0))} pagos
                  <ChevronDown className={cn("size-4 transition", showDone && "rotate-180")} />
                </button>
                {(showDone || groups.concluido.some((e) => e.job_id === jobId)) && (
                  <div className="mt-2"><DoneList list={groups.concluido} jobId={jobId} onPick={choose} /></div>
                )}
              </div>
            )}
          </div>

          {board.isLoading || !jobId ? <Spinner /> : board.error || !data ? (
            <p className="rounded-xl bg-destructive-soft px-4 py-3 text-sm text-destructive">Não foi possível carregar os pagamentos desta vaga. {errMsg(board.error)}</p>
          ) : !rows.length ? (
            <EmptyState icon={Wallet} title="Nenhum contratado nesta vaga" />
          ) : (
            <>
              {data.charge && <ChargeCard charge={data.charge} people={rows.length} gross={totals.total} />}
              <CommissionsSummary jobId={jobId} />

              <section className="overflow-hidden rounded-3xl bg-sidebar text-sidebar-foreground shadow-card" aria-label="Resumo dos pagamentos">
                <div className="grid gap-4 p-5 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)] sm:items-center">
                  <div>
                    <div className="flex items-center gap-2 text-sm font-semibold text-sidebar-foreground/80">
                      <Wallet className="size-4" /> Falta pagar
                    </div>
                    <div className="mt-1 font-display text-3xl font-extrabold text-cta sm:text-4xl">{money(totals.due)}</div>
                    <p className="mt-1 text-xs text-sidebar-foreground/70">
                      {totals.due > 0 ? "Valor pendente para a equipe deste evento." : "Tudo pago para a equipe deste evento."}
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="rounded-2xl bg-sidebar-accent p-3">
                      <div className="text-xs text-sidebar-foreground/70">Total da equipe</div>
                      <div className="mt-1 font-display text-lg font-extrabold">{money(totals.total)}</div>
                    </div>
                    <div className="rounded-2xl bg-sidebar-accent p-3">
                      <div className="flex items-center gap-1.5 text-xs text-sidebar-foreground/70"><span className="size-1.5 rounded-full bg-success" />Já pago</div>
                      <div className="mt-1 font-display text-lg font-extrabold">{money(totals.paid)}</div>
                    </div>
                  </div>
                </div>
              </section>
              {working > 0 && (
                <p className="rounded-xl bg-primary-soft/60 px-4 py-3 text-sm text-primary">
                  {working === 1 ? "1 pessoa ainda está trabalhando" : `${working} pessoas ainda estão trabalhando`}: entram no pagamento quando a saída for registrada{rows.some((x) => x.exit_pending != null && x.exit_pending) ? "" : " ou quando o evento terminar"}.
                </p>
              )}

              <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap" role="group" aria-label="Filtrar pagamentos">
                {FILTERS.map(([key, label]) => {
                  const count = rows.filter((r) => matchesPayFilter(r, key, ended)).length;
                  return (
                    <button key={key} type="button" onClick={() => setFilter(key)} aria-pressed={filter === key}
                      className={cn("flex min-h-10 items-center justify-center gap-1.5 rounded-xl border border-border px-3 py-2 text-sm font-semibold transition", filter === key ? "border-foreground bg-foreground text-background" : "bg-card hover:bg-muted/60")}>
                      <span>{label}</span>
                      <span className={cn("rounded-md px-1.5 py-0.5 text-xs tabular-nums", filter === key ? "bg-background/15 text-background" : "bg-muted text-muted-foreground")}>{count}</span>
                    </button>
                  );
                })}
              </div>

              {!shown.length ? (
                <p className="rounded-2xl border bg-card p-6 text-center text-sm text-muted-foreground">Ninguém neste filtro.</p>
              ) : (
                <ul className="space-y-3">
                  {shown.map((r) => (
                    <PersonRow key={r.booking_id} row={r} direct={direct}
                      picked={picked.includes(r.booking_id)} working={isWorking(r, ended)} onToggle={() => toggle(r.booking_id)}
                      onMark={() => setMarking([r])} onUndo={() => setUndoing(r)} onThread={() => r.payment_id && setThread(r.payment_id)} />
                  ))}
                </ul>
              )}
              {thread && <PaymentThreadDialog paymentId={thread} onClose={() => setThread(null)} />}

              {direct && (
                <p className="text-xs text-muted-foreground">
                  Quem você marca como pago recebe um aviso e pode tocar em Não recebi. Pague a diária combinada: a empresa não paga taxa por pessoa.
                </p>
              )}

              {direct && pickedRows.length > 0 && (
                <div className="sticky bottom-4 z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-sidebar px-5 py-3 text-sidebar-foreground shadow-lg">
                  <span className="font-bold">{pickedRows.length} {pickedRows.length === 1 ? "selecionado" : "selecionados"} · {money(pickedSum)}</span>
                  <Button variant="cta" onClick={() => setMarking(pickedRows)}>Marcar como pago</Button>
                </div>
              )}
            </>
          )}
        </>
      )}
      <MarkDialog rows={marking} onClose={() => setMarking(null)} onDone={refresh} />
      <UndoDialog row={undoing} onClose={() => setUndoing(null)} onDone={refresh} />
    </div>
  );
}

function ChargeCard({ charge, people, gross }: { charge: Charge; people: number; gross: number }) {
  const received = charge.status === "paid";
  const qc = useQueryClient();
  const [paying, setPaying] = useState(false);
  const startCompany = useServerFn(startCompanyPix);
  const startPix = useCallback(() => startCompany({ data: { payment: charge.payment_id } }), [startCompany, charge.payment_id]);
  const onPaid = useCallback(() => { void qc.invalidateQueries({ queryKey: ["payment-board"] }); }, [qc]);
  const fee = Math.max(0, Number(charge.amount) - gross);
  const code = charge.pix_key
    ? pixCopyPaste({ key: charge.pix_key, name: "GiraJob", city: null, amount: Number(charge.amount), txid: charge.reference })
    : null;
  return (
    <section className="grid gap-5 rounded-3xl bg-sidebar p-5 text-sidebar-foreground md:grid-cols-2">
      <div>
        <span className={cn("inline-block rounded-md px-2 py-0.5 text-[11px] font-extrabold uppercase tracking-wide", received ? "bg-success-soft text-success" : "bg-cta-soft text-cta-ink")}>
          {received ? "Recebido" : "Aguardando pagamento"}
        </span>
        <h2 className="mt-2 text-xl font-extrabold">Pague à GiraJob e nós pagamos a equipe</h2>
        <p className="mt-1 text-sm opacity-80">
          {people} {people === 1 ? "pessoa" : "pessoas"} · {brl(gross)} em diárias{fee > 0.005 ? ` + ${brl(fee)} de taxa GiraJob` : ""}
        </p>
        <div className="mt-2 font-display text-4xl font-extrabold text-cta">{brl(charge.amount)}</div>
        <p className="mt-1 text-sm opacity-80">Referência {charge.reference}</p>
      </div>
      <div className="rounded-2xl bg-sidebar-accent p-4 text-sidebar-foreground">
        {received ? (
          <p className="text-sm">Recebemos seu pagamento. A GiraJob paga cada pessoa e a linha dela fica verde.</p>
        ) : charge.pix_key ? (
          <>
            <Button variant="cta" className="mb-3 w-full" onClick={() => setPaying(true)}><QrCode /> Pagar com Pix</Button>
            <div className="text-sm opacity-80">Ou pela chave Pix da GiraJob</div>
            <div className="mt-1.5 flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded-xl bg-sidebar px-3 py-2.5 text-sm text-sidebar-foreground">{charge.pix_key}</code>
              <Button variant="cta" onClick={() => copy(charge.pix_key, "Chave Pix copiada")}><Copy /> Copiar</Button>
            </div>
            {code && (
              <Button variant="outline" className="mt-3 text-foreground" onClick={() => copy(code, "Código Pix copiado. Cole no app do seu banco.")}>
                Pix copia e cola com o valor
              </Button>
            )}
            <p className="mt-3 text-xs opacity-80">
              {charge.boleto ? `Boleto: ${charge.boleto} ` : ""}Assim que o valor cair, a GiraJob paga cada pessoa e a linha fica verde.
            </p>
          </>
        ) : (
          <p className="text-sm">{charge.boleto || "A chave Pix da GiraJob ainda não foi informada. Fale com o suporte GiraJob para pagar."}</p>
        )}
      </div>
      {paying && <PixPayDialog title="Pagar a equipe pela GiraJob" start={startPix} onPaid={onPaid} onClose={() => setPaying(false)} />}
    </section>
  );
}

type BonusRow = PayRow & { daily: number; bonus: number; dispute: string | null };

function PersonRow({ row: r, direct, picked, working, onToggle, onMark, onUndo, onThread }: {
  row: BonusRow; direct: boolean; picked: boolean; working: boolean; onToggle: () => void; onMark: () => void; onUndo: () => void; onThread: () => void;
}) {
  const noPay = isNoPay(r);
  const noEntry = !noPay && isNoEntryUnpaid(r);
  const paid = isPaid(r) || noPay;  // nothing to pay: same controls hidden as a paid row
  const hours = workedHours(r.entry_at, r.exit_at);
  const type = PIX_TYPE_LABEL[r.pix_key_type ?? ""];
  const code = r.pix_key ? pixCopyPaste({ key: r.pix_key, keyType: r.pix_key_type, name: r.name, city: r.city, amount: Number(r.gross) }) : null;
  return (
    <li className={cn("overflow-hidden rounded-3xl border bg-card shadow-card transition", picked && !paid ? "border-primary" : "border-border")}>
      <div className="p-4 sm:p-5">
        <div className="flex items-start gap-3">
          {direct && !paid && !noEntry && !working && (
            <input type="checkbox" checked={picked} onChange={onToggle} aria-label={`Selecionar ${r.name}`} className="mt-3 size-5 shrink-0 accent-primary" />
          )}
          <span className="grid size-11 shrink-0 place-items-center rounded-full bg-primary-soft text-sm font-extrabold text-primary" aria-hidden>{initials(r.name)}</span>
          <div className="min-w-0 flex-1">
            <div className="break-words font-display text-base font-extrabold leading-tight">{r.name}</div>
            {r.role_label && <div className="mt-0.5 text-sm text-muted-foreground">{r.role_label}</div>}
          </div>
          <span className="shrink-0 text-right">
            <span className={cn("block font-display text-xl font-extrabold", noPay && "text-muted-foreground line-through")}>{money(Number(r.gross))}</span>
            {r.bonus > 0 && <span className="block max-w-32 text-xs text-muted-foreground">diária {money(r.daily)} + bônus {money(r.bonus)}</span>}
          </span>
        </div>

        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-3">
          <span className="text-sm text-muted-foreground">
            {r.entry_at ? (
              <span>{fmtTime(r.entry_at)}{r.exit_at ? ` às ${fmtTime(r.exit_at)}` : " · sem saída registrada"}{hours ? ` · ${hours}` : ""}</span>
            ) : (
              <span className="font-semibold text-destructive">Sem entrada registrada</span>
            )}
          </span>
          {noPay ? (
            <span className="rounded-full bg-muted px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide text-muted-foreground">{EXIT_LABEL[r.exit_outcome ?? ""] ?? "Sem pagamento"}</span>
          ) : paid ? (
            <span className="rounded-full bg-success-soft px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide text-success">
              {r.paid_method === "girajob" ? "Pago pela GiraJob" : `Pago · ${METHOD_LABEL[r.paid_method ?? ""] ?? "Outro"}`}{r.paid_at ? ` · ${paidStamp(r.paid_at)}` : ""}
            </span>
          ) : noEntry ? (
            <span className="rounded-full bg-muted px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide text-muted-foreground">Não entrou</span>
          ) : working ? (
            <span className="rounded-full bg-primary-soft px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide text-primary">{r.exit_at || r.exit_pending ? "Aguardando saída" : "Trabalhando"}</span>
          ) : direct ? (
            <span className="rounded-full bg-cta-soft px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide text-cta-ink">A pagar</span>
          ) : (
            <span className="rounded-full bg-primary-soft px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide text-primary">A GiraJob vai pagar</span>
          )}
        </div>

        {working ? (
          <div className="mt-4 space-y-2 rounded-2xl bg-primary-soft/60 px-3 py-2 text-sm text-primary">
            <p>{r.exit_pending && r.exit_at
              ? r.auto_exit ? "Saída automática do sistema: confirme a saída para liberar o pagamento." : "Falta confirmar a saída: o pagamento é liberado depois da saída."
              : "Em andamento: o pagamento fica pronto quando a saída for registrada" + (r.exit_pending ? "." : " ou quando o evento terminar.")}</p>
            {r.exit_pending && r.exit_at && <ConfirmExitButton bookingId={r.booking_id} auto={!!r.auto_exit} />}
          </div>
        ) : noPay ? (
          <p className="mt-4 rounded-2xl bg-muted px-3 py-2 text-sm text-muted-foreground">Saiu antes do fim sem pagamento: não entra no total nem na lista de Pix.{r.exit_note ? ` Motivo: ${r.exit_note}` : ""}</p>
        ) : (
          <div className="mt-4 space-y-3">
            {r.pix_key ? (
              <div className="rounded-2xl bg-muted/60 p-3">
                <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{direct ? `Pix${type ? ` (${type})` : ""}` : "Chave cadastrada"}</div>
                <code className="mt-1 block break-all text-sm font-semibold">{r.pix_key}</code>
              </div>
            ) : (
              <p className="rounded-2xl bg-muted/60 px-3 py-2 text-sm text-muted-foreground">
                {direct ? "Ainda não cadastrou a chave Pix. Pague em dinheiro ou peça para cadastrar." : "Ainda não cadastrou a chave Pix."}
              </p>
            )}
            {direct && !paid && (
              <div className="grid gap-2 sm:flex sm:flex-wrap">
                {r.pix_key && <Button variant="outline" className="w-full sm:w-auto" onClick={() => copy(r.pix_key!, "Chave copiada")}><Copy /> Copiar chave</Button>}
                {direct && !paid && code && <Button variant="outline" className="w-full sm:w-auto" onClick={() => copy(code, `Código Pix de ${money(Number(r.gross))} copiado. Cole no app do seu banco.`)}><QrCode /> Pix copia e cola</Button>}
                <Button variant="cta" className="w-full sm:ml-auto sm:w-auto" onClick={onMark}>{noEntry ? "Pagar mesmo assim" : "Marcar como pago"}</Button>
              </div>
            )}
            {direct && paid && r.can_undo && <div className="flex justify-end"><Button size="sm" variant="ghost" onClick={onUndo}>Desfazer</Button></div>}
          </div>
        )}
      </div>
      {(r.dispute || r.not_received_at) && (
        <div className={cn("mx-4 mb-4 flex flex-wrap items-center gap-2 rounded-2xl px-3 py-2 text-sm font-semibold sm:mx-5 sm:mb-5", r.dispute === "resolvida" ? "bg-success-soft text-success" : "bg-destructive-soft text-destructive")}>
          <span className="min-w-0 flex-1">
            {r.dispute === "resolvida" ? "Conversa sobre o pagamento encerrada"
              : r.dispute === "respondida" ? `Você respondeu. Aguardando ${r.name.split(" ")[0]} confirmar.`
              : r.dispute === "com_girajob" ? "A GiraJob está analisando o pagamento"
              : `${r.name.split(" ")[0]} avisou que não recebeu${r.not_received_note ? `: “${r.not_received_note}”` : "."}`}
          </span>
          {r.payment_id && <Button size="sm" variant={r.dispute === "aberta" ? "cta" : "outline"} onClick={onThread}>{r.dispute === "aberta" ? "Responder com comprovante" : "Ver conversa"}</Button>}
        </div>
      )}
    </li>
  );
}

function MarkDialog({ rows, onClose, onDone }: { rows: PayRow[] | null; onClose: () => void; onDone: () => void }) {
  const [method, setMethod] = useState<PayMethod>("pix");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (rows) { setMethod("pix"); setNote(""); } }, [rows]);
  const sum = (rows ?? []).reduce((s, r) => s + Number(r.gross), 0);

  async function save() {
    if (!rows?.length) return;
    setBusy(true);
    try {
      // People without a registered entry are not on the list yet: their line is created now.
      const ids: string[] = [];
      for (const r of rows) {
        if (r.payment_id) { ids.push(r.payment_id); continue; }
        const made = await supabase.rpc("payment_for_booking", { _booking: r.booking_id });
        if (made.error) throw made.error;
        ids.push(made.data);
      }
      const trimmed = note.trim();
      const { error } = await supabase.rpc("mark_payments_paid", { _payments: ids, _method: method, ...(trimmed ? { _note: trimmed } : {}) });
      if (error) throw error;
      toast.success(rows.length === 1 ? `${rows[0]!.name} marcado como pago` : `${rows.length} pessoas marcadas como pagas`);
      onClose();
      onDone();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={!!rows} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Como foi o pagamento?</DialogTitle>
          <DialogDescription>
            {rows?.length === 1 ? `${rows[0]!.name} · ${money(sum)}` : `${rows?.length ?? 0} pessoas · ${money(sum)}`}. Cada pessoa recebe um aviso.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2" role="radiogroup" aria-label="Forma de pagamento">
          {METHODS.map(([key, label]) => (
            <button key={key} type="button" role="radio" aria-checked={method === key} onClick={() => setMethod(key)}
              className={cn("rounded-xl border-2 px-4 py-3 text-left font-semibold transition", method === key ? "border-primary bg-primary-soft" : "border-border bg-card")}>
              {label}
            </button>
          ))}
        </div>
        <Field label="Observação (opcional)">
          <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder={method === "outro" ? "Ex.: transferência TED" : "Ex.: pago ao fim do evento"} />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancelar</Button>
          <Button variant="cta" onClick={save} disabled={busy}>{busy ? "Salvando…" : "Confirmar pagamento"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function UndoDialog({ row, onClose, onDone }: { row: PayRow | null; onClose: () => void; onDone: () => void }) {
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (row) setReason(""); }, [row]);

  async function save() {
    if (!row?.payment_id) return;
    setBusy(true);
    const { error } = await supabase.rpc("undo_payment_paid", { _payment: row.payment_id, _reason: reason });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success("Pagamento voltou para A pagar");
    onClose();
    onDone();
  }

  return (
    <Dialog open={!!row} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Desfazer o pagamento</DialogTitle>
          <DialogDescription>{row?.name} volta para “A pagar” e é avisado. Só é possível nas primeiras 24 horas.</DialogDescription>
        </DialogHeader>
        <Field label="Motivo">
          <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} placeholder="Ex.: marquei a pessoa errada" />
        </Field>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={busy}>Cancelar</Button>
          <Button variant="destructive" onClick={save} disabled={busy || !reason.trim()}>{busy ? "Desfazendo…" : "Desfazer"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function EventGroup({ title, tone, list, jobId, onPick, empty }: { title: string; tone: PayGroup; list: EventPay[]; jobId: string | null; onPick: (id: string) => void; empty?: string }) {
  const color = { pendente: "text-cta-ink", proximo: "text-primary", concluido: "text-success" }[tone];
  return (
    <section>
      {title && <h2 className={cn("mb-2 text-sm font-bold", color)}>{title}{list.length ? ` (${list.length})` : ""}</h2>}
      {!list.length ? (empty ? <p className="flex items-center gap-3 rounded-xl bg-success-soft px-4 py-2.5 text-sm font-semibold text-success"><MascotPose pose="concluido" className="w-12" />{empty}</p> : null) : (
        <div className="flex flex-wrap gap-2">
          {list.map((e) => (
            <button key={e.job_id} type="button" onClick={() => onPick(e.job_id)} aria-pressed={jobId === e.job_id}
              className={cn("min-w-44 rounded-xl border-2 px-4 py-2 text-left text-sm font-bold shadow-card transition",
                jobId === e.job_id ? "border-primary bg-primary-soft" : tone === "concluido" ? "border-success/30 bg-success-soft/40" : tone === "pendente" ? "border-cta/40 bg-card" : "border-border bg-card")}>
              <span className="flex items-center gap-1.5">{tone === "concluido" && <CheckCircle2 className="size-4 shrink-0 text-success" />}{e.title}</span>
              <span className="block text-xs font-normal text-muted-foreground">{fmtDate(e.starts_at)}</span>
              <span className={cn("block text-xs font-semibold", color)}>{payLine(e, tone)}{tone === "pendente" && e.to_pay_amount ? ` · ${brl(e.to_pay_amount)}` : ""}</span>
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

/** Finished events: one line each, by month with the month's totals; search by name; older months folded. */
function DoneList({ list, jobId, onPick }: { list: EventPay[]; jobId: string | null; onPick: (id: string) => void }) {
  const [q, setQ] = useState("");
  const months = doneByMonth(list.filter((e) => matchesEvent(e, q)));
  const [open, setOpen] = useState<string[]>(() => {
    const first = doneByMonth(list)[0]?.key;
    const current = list.find((e) => e.job_id === jobId);
    return [first, current ? doneByMonth([current])[0]?.key : undefined].filter(Boolean) as string[];
  });
  return (
    <div className="space-y-3">
      {list.length > 6 && (
        <div className="relative max-w-sm">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar evento" className="pl-9" />
        </div>
      )}
      {!months.length && <p className="text-sm text-muted-foreground">Nenhum evento com esse nome.</p>}
      {months.map((m) => {
        const isOpen = !!q.trim() || open.includes(m.key);
        return (
          <section key={m.key} className="overflow-hidden rounded-2xl border bg-card shadow-card">
            <button type="button" aria-expanded={isOpen} onClick={() => setOpen((o) => (o.includes(m.key) ? o.filter((k) => k !== m.key) : [...o, m.key]))}
              className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left">
              <span className="min-w-0">
                <span className="block font-bold">{m.label}</span>
                <span className="block text-xs text-muted-foreground">
                  {m.events.length} {m.events.length === 1 ? "evento" : "eventos"} · {m.people} {m.people === 1 ? "pessoa paga" : "pessoas pagas"} · <span className="font-semibold text-success">{brl(m.amount)} pagos</span>
                </span>
              </span>
              <ChevronDown className={cn("size-4 shrink-0 transition", isOpen && "rotate-180")} />
            </button>
            {isOpen && (
              <ul className="divide-y border-t">
                {m.events.map((e) => {
                  const early = endedEarly(e);
                  return (
                    <li key={e.job_id}>
                      <button type="button" onClick={() => onPick(e.job_id)} aria-pressed={jobId === e.job_id}
                        className={cn("flex w-full items-center gap-3 px-4 py-2.5 text-left text-sm", jobId === e.job_id ? "bg-primary-soft" : "hover:bg-muted/50")}>
                        {early ? <XCircle className="size-4 shrink-0 text-muted-foreground" /> : <CheckCircle2 className="size-4 shrink-0 text-success" />}
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-semibold">{e.title}</span>
                          <span className="block text-xs text-muted-foreground">
                            {fmtDate(e.starts_at)} · {early ? "Encerrado antes da data" : e.paid ? `${e.paid} ${e.paid === 1 ? "pessoa" : "pessoas"}` : "Ninguém para pagar"}
                          </span>
                        </span>
                        {!early && Number(e.paid_amount) > 0 && <span className="shrink-0 font-bold tabular-nums">{brl(Number(e.paid_amount))}</span>}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}

/** Company rule "pagamento só depois da saída": confirm the system's exit or register it now (with reason). */
function ConfirmExitButton({ bookingId, auto }: { bookingId: string; auto: boolean }) {
  const qc = useQueryClient();
  const canExit = useCan("saida");
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("");
  const [asking, setAsking] = useState(false);
  if (!canExit) return <p className="text-xs">Quem tem “Registrar saída” confirma a saída.</p>;
  async function go() {
    setBusy(true);
    const { error } = await supabase.rpc("confirm_exit", { _booking: bookingId, ...(reason.trim() ? { _reason: reason.trim() } : {}) });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success("Saída confirmada: o pagamento foi liberado");
    setAsking(false);
    void qc.invalidateQueries({ queryKey: ["payment-board"] });
    void qc.invalidateQueries({ queryKey: ["payment-overview"] });
  }
  if (auto) return <Button size="sm" variant="outline" disabled={busy} onClick={() => void go()}>Confirmar saída</Button>;
  return asking ? (
    <div className="flex gap-2">
      <Input value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="Motivo (ex.: saiu no fim, sem leitura)" className="h-9 bg-card" />
      <Button size="sm" disabled={busy || reason.trim().length < 5} onClick={() => void go()}>Registrar</Button>
    </div>
  ) : <Button size="sm" variant="outline" onClick={() => setAsking(true)}>Registrar saída sem leitura</Button>;
}

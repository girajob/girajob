import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Copy, Wallet } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { EmptyState, Field, PageHeader, Spinner } from "@/components/gj";
import { useMe } from "@/lib/session";
import { companyJobsQuery } from "@/lib/contractor-queries";
import { brl, errMsg, fmtDate, fmtTime } from "@/lib/format";
import { pixCopyPaste } from "@/lib/pix";
import {
  isPaid, matchesPayFilter, METHOD_LABEL, paidStamp, payTotals, PIX_TYPE_LABEL, workedHours,
  type PayBoard, type PayFilter, type PayMethod, type PayRow,
} from "@/lib/payments";
import { cn } from "@/lib/utils";
import { PaymentThreadDialog } from "@/components/payment-thread";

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
  const jobs = useQuery({ ...companyJobsQuery(me?.company?.id ?? ""), enabled: !!me?.company?.id });
  const withHires = useMemo(() => jobs.data?.filter((j) => (j.bookings ?? []).some((b) => b.status !== "cancelled")) ?? [], [jobs.data]);
  const [jobId, setJobId] = useState<string | null>(null);
  const [filter, setFilter] = useState<PayFilter>("todos");
  const [picked, setPicked] = useState<string[]>([]);
  const [marking, setMarking] = useState<PayRow[] | null>(null);
  const [undoing, setUndoing] = useState<PayRow | null>(null);

  useEffect(() => {
    if (!jobId && withHires[0]) setJobId(withHires[0].id);
  }, [jobId, withHires]);

  // Opening a job brings its payment list up to date (and the GiraJob charge, when GiraJob pays): both calls are idempotent.
  const board = useQuery({
    queryKey: ["payment-board", jobId],
    enabled: !!jobId,
    queryFn: async () => {
      const made = await supabase.rpc("generate_payment_list", { _job: jobId! });
      if (made.error) throw made.error;
      const { data, error } = await supabase.rpc("job_payment_board", { _job: jobId! });
      if (error) throw error;
      const b = data as unknown as PayBoard;
      let charge: Charge | null = null;
      if (b.payer === "girajob" && b.rows.length) {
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
  const totals = payTotals(rows);
  const shown = rows.filter((r) => matchesPayFilter(r, filter));
  const pickedRows = rows.filter((r) => picked.includes(r.booking_id) && !isPaid(r));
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
      {jobs.isLoading ? <Spinner /> : !withHires.length ? (
        <EmptyState icon={Wallet} title="Nenhuma contratação ainda" text="Quando você contratar profissionais para uma vaga, ela aparece aqui." />
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {withHires.map((j) => (
              <button key={j.id} type="button" onClick={() => choose(j.id)} aria-pressed={jobId === j.id}
                className={cn("rounded-xl border-2 px-4 py-2 text-left text-sm font-bold shadow-card transition", jobId === j.id ? "border-primary bg-primary-soft" : "border-border bg-card")}>
                {j.title}
                <span className="block text-xs font-normal text-muted-foreground">
                  {fmtDate(j.starts_at)}{new Date(j.ends_at) < new Date() ? " · encerrado" : ""}
                </span>
              </button>
            ))}
          </div>

          {board.isLoading || !jobId ? <Spinner /> : board.error || !data ? (
            <p className="rounded-xl bg-destructive-soft px-4 py-3 text-sm text-destructive">Não foi possível carregar os pagamentos desta vaga. {errMsg(board.error)}</p>
          ) : !rows.length ? (
            <EmptyState icon={Wallet} title="Nenhum contratado nesta vaga" />
          ) : (
            <>
              {data.charge && <ChargeCard charge={data.charge} people={rows.length} gross={totals.total} />}

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="rounded-2xl border bg-card p-4 shadow-card">
                  <div className="text-sm text-muted-foreground">Total da equipe</div>
                  <div className="font-display text-2xl font-extrabold">{money(totals.total)}</div>
                </div>
                <div className="rounded-2xl bg-success-soft p-4 text-success">
                  <div className="text-sm">Já pago</div>
                  <div className="font-display text-2xl font-extrabold">{money(totals.paid)}</div>
                </div>
                <div className="rounded-2xl bg-cta-soft p-4 text-cta-ink">
                  <div className="text-sm">Falta pagar</div>
                  <div className="font-display text-2xl font-extrabold">{money(totals.due)}</div>
                </div>
              </div>

              <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar">
                {FILTERS.map(([key, label]) => (
                  <button key={key} type="button" onClick={() => setFilter(key)} aria-pressed={filter === key}
                    className={cn("rounded-full border px-4 py-1.5 text-sm font-semibold transition", filter === key ? "border-foreground bg-foreground text-background" : "bg-card")}>
                    {label}
                  </button>
                ))}
              </div>

              {!shown.length ? (
                <p className="rounded-2xl border bg-card p-6 text-center text-sm text-muted-foreground">Ninguém neste filtro.</p>
              ) : (
                <ul className="space-y-3">
                  {shown.map((r) => (
                    <PersonRow key={r.booking_id} row={r} direct={direct}
                      picked={picked.includes(r.booking_id)} onToggle={() => toggle(r.booking_id)}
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
            <div className="text-sm opacity-80">Chave Pix da GiraJob</div>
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
    </section>
  );
}

type BonusRow = PayRow & { daily: number; bonus: number; dispute: string | null };

function PersonRow({ row: r, direct, picked, onToggle, onMark, onUndo, onThread }: {
  row: BonusRow; direct: boolean; picked: boolean; onToggle: () => void; onMark: () => void; onUndo: () => void; onThread: () => void;
}) {
  const paid = isPaid(r);
  const hours = workedHours(r.entry_at, r.exit_at);
  const type = PIX_TYPE_LABEL[r.pix_key_type ?? ""];
  const code = r.pix_key ? pixCopyPaste({ key: r.pix_key, keyType: r.pix_key_type, name: r.name, city: r.city, amount: Number(r.gross) }) : null;
  return (
    <li className={cn("rounded-2xl border-2 bg-card p-4 shadow-card", picked && !paid ? "border-primary" : "border-border")}>
      <div className="flex flex-wrap items-center gap-3">
        {direct && !paid && (
          <input type="checkbox" checked={picked} onChange={onToggle} aria-label={`Selecionar ${r.name}`} className="size-5 shrink-0 accent-primary" />
        )}
        <span className="grid size-10 shrink-0 place-items-center rounded-full bg-primary-soft text-sm font-extrabold text-primary" aria-hidden>{initials(r.name)}</span>
        <div className="min-w-0 flex-1">
          <div className="truncate font-bold">{r.name}</div>
          <div className="text-sm text-muted-foreground">
            {r.role_label ? `${r.role_label} · ` : ""}
            {r.entry_at ? (
              <>{fmtTime(r.entry_at)}{r.exit_at ? ` às ${fmtTime(r.exit_at)}` : " · sem saída registrada"}{hours ? ` · ${hours}` : ""}</>
            ) : (
              <span className="font-semibold text-destructive">Sem entrada registrada</span>
            )}
          </div>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-right">
            <span className="block font-display text-xl font-extrabold">{money(Number(r.gross))}</span>
            {r.bonus > 0 && <span className="block text-xs text-muted-foreground">diária {money(r.daily)} + bônus {money(r.bonus)}</span>}
          </span>
          {paid ? (
            <span className="rounded-md bg-success-soft px-2 py-0.5 text-[11px] font-extrabold uppercase tracking-wide text-success">
              {r.paid_method === "girajob" ? "Pago pela GiraJob" : `Pago · ${METHOD_LABEL[r.paid_method ?? ""] ?? "Outro"}`}{r.paid_at ? ` · ${paidStamp(r.paid_at)}` : ""}
            </span>
          ) : direct ? (
            <span className="rounded-md bg-cta-soft px-2 py-0.5 text-[11px] font-extrabold uppercase tracking-wide text-cta-ink">A pagar</span>
          ) : (
            <span className="rounded-md bg-primary-soft px-2 py-0.5 text-[11px] font-extrabold uppercase tracking-wide text-primary">A GiraJob vai pagar</span>
          )}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
        {r.pix_key ? (
          <>
            <span className="text-muted-foreground">{direct ? `Pix${type ? ` (${type})` : ""}:` : "Chave cadastrada:"}</span>
            <code className="max-w-full truncate rounded-md bg-muted px-2 py-0.5">{r.pix_key}</code>
            {direct && !paid && (
              <>
                <Button size="sm" variant="outline" onClick={() => copy(r.pix_key!, "Chave copiada")}>Copiar chave</Button>
                {code && <Button size="sm" variant="outline" onClick={() => copy(code, `Código Pix de ${money(Number(r.gross))} copiado. Cole no app do seu banco.`)}>Pix copia e cola</Button>}
              </>
            )}
          </>
        ) : (
          <span className="text-muted-foreground">
            {direct ? "Ainda não cadastrou a chave Pix. Pague em dinheiro ou peça para cadastrar." : "Ainda não cadastrou a chave Pix."}
          </span>
        )}
        {direct && !paid && <Button size="sm" variant="secondary" className="ml-auto" onClick={onMark}>Marcar como pago</Button>}
        {direct && paid && r.can_undo && <Button size="sm" variant="ghost" className="ml-auto" onClick={onUndo}>Desfazer</Button>}
      </div>
      {(r.dispute || r.not_received_at) && (
        <div className={cn("mt-3 flex flex-wrap items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold", r.dispute === "resolvida" ? "bg-success-soft text-success" : "bg-destructive-soft text-destructive")}>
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

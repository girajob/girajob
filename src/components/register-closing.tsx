import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Calculator, Plus, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { errMsg } from "@/lib/format";
import { CommissionsPanel } from "@/components/commissions-panel";
import { cn } from "@/lib/utils";
import {
  cleanMethods, CLOSING_STATUS, parseMoney, closingTotals, differenceText, money, totalsByMethod,
  type Closing, type ClosingLine, type JobRegister, type RegisterPerson,
} from "@/lib/register";

const TONE = { ok: "bg-success-soft text-success", bad: "bg-destructive-soft text-destructive", info: "bg-primary-soft text-primary" } as const;

export function useJobRegister(jobId: string, enabled = true) {
  return useQuery({
    queryKey: ["job-register", jobId],
    enabled,
    refetchInterval: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("job_register", { _job: jobId });
      if (error) return null;
      return data as unknown as JobRegister;
    },
  });
}

/** Company job page: which roles close a register, the payment methods, and what was closed. */
export function RegisterSetup({ jobId, canEdit, canMoney }: { jobId: string; canEdit: boolean; canMoney: boolean }) {
  const qc = useQueryClient();
  const reg = useJobRegister(jobId);
  const roles = useQuery({
    queryKey: ["job-roles-register", jobId],
    queryFn: async () => {
      const { data } = await supabase.from("job_roles").select("id, label").eq("job_id", jobId).order("label");
      return data ?? [];
    },
  });
  const [editMethods, setEditMethods] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  if (!roles.data?.length || !reg.data) return null;
  const r = reg.data;
  const on = new Set(r.roles);
  if (!canEdit && !canMoney && on.size === 0) return null;

  async function toggle(role: string, value: boolean) {
    setBusy(role);
    const { error } = await supabase.rpc("set_role_register", { _role: role, _on: value });
    setBusy(null);
    if (error) { toast.error(errMsg(error)); return; }
    void qc.invalidateQueries({ queryKey: ["job-register", jobId] });
  }

  const byMethod = totalsByMethod(r.methods, r.closings);
  const grand = byMethod.reduce((s, l) => s + l.amount, 0);
  return (
    <section id="vendas" className="scroll-mt-20 rounded-2xl border bg-card p-4 shadow-card">
      <h2 className="flex items-center gap-2 font-extrabold"><Calculator className="size-5 text-primary" /> Vendas do evento</h2>
      <p className="mb-3 text-sm text-muted-foreground">
        Ligue "Fecha caixa" nos cargos que vendem. Na saída, quem tem a permissão <b>Fechar caixa</b> lança quanto a pessoa vendeu
        em cada forma de pagamento; o sistema soma, confere o dinheiro com o troco do kit e a pessoa aceita no app.
      </p>
      <ul className="divide-y">
        {roles.data.map((role) => (
          <li key={role.id} className="flex items-center gap-3 py-2.5">
            <span className="min-w-0 flex-1 font-semibold">{role.label}</span>
            {canEdit ? (
              <label className="flex items-center gap-2 text-sm">
                Fecha caixa
                <Switch checked={on.has(role.id)} disabled={busy === role.id} onCheckedChange={(v) => void toggle(role.id, v)} aria-label={`${role.label} fecha caixa`} />
              </label>
            ) : (
              <span className="text-sm text-muted-foreground">{on.has(role.id) ? "Fecha caixa" : "Não fecha caixa"}</span>
            )}
          </li>
        ))}
      </ul>
      {on.size > 0 && (
        <div className="mt-3 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">Formas de pagamento:</span>
          {r.methods.map((m) => <span key={m} className="rounded-lg bg-muted px-2 py-0.5 font-semibold">{m}</span>)}
          {canEdit && <Button size="sm" variant="ghost" onClick={() => setEditMethods(true)}>Editar</Button>}
        </div>
      )}
      {r.closings.length > 0 && (
        <div className="mt-4 space-y-3">
          <div className="rounded-xl bg-muted/60 p-3">
            <div className="flex justify-between font-extrabold"><span>Total vendido</span><span className="tabular-nums">{money(grand)}</span></div>
            <div className="mt-1 grid grid-cols-2 gap-x-4 text-sm sm:grid-cols-4">
              {byMethod.map((l) => <div key={l.method} className="flex justify-between gap-2"><span className="text-muted-foreground">{l.method}</span><span className="tabular-nums">{money(l.amount)}</span></div>)}
            </div>
          </div>
          <ul className="divide-y rounded-xl border">
            {r.closings.map((c) => {
              const p = r.people.find((x) => x.booking_id === c.booking_id);
              return <ClosingRow key={c.id} c={c} who={`${p?.name ?? "Profissional"}${r.people.some((x) => x.day_no > 1) || c.day_no > 1 ? ` · dia ${c.day_no}` : ""}`} />;
            })}
          </ul>
        </div>
      )}
      {canMoney && <CommissionsPanel jobId={jobId} />}
      {editMethods && <MethodsEditor jobId={jobId} methods={r.methods} onClose={() => setEditMethods(false)} />}
    </section>
  );
}

function ClosingRow({ c, who }: { c: Closing; who: string }) {
  const st = CLOSING_STATUS[c.status];
  const dif = differenceText(c.difference);
  return (
    <li className="space-y-1 p-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-semibold">{who}</span>
        <span className="font-extrabold tabular-nums">{money(c.total)}</span>
      </div>
      <div className="text-muted-foreground">{c.amounts.filter((l) => Number(l.amount) > 0).map((l) => `${l.method} ${money(l.amount)}`).join(" · ") || "Sem vendas"}</div>
      <div className="flex flex-wrap gap-1.5">
        <span className={cn("rounded-lg px-2 py-0.5 text-xs font-bold", TONE[st.tone])}>{st.label}</span>
        {dif && <span className={cn("rounded-lg px-2 py-0.5 text-xs font-bold", TONE[dif.tone])}>{dif.text}</span>}
        {c.closed_by_name && <span className="text-xs text-muted-foreground">por {c.closed_by_name.split(" ")[0]}</span>}
      </div>
      {c.note && <div className="text-xs text-muted-foreground">Obs.: {c.note}</div>}
      {c.status === "contestado" && c.answer_note && <div className="rounded-lg bg-destructive/10 px-2 py-1 text-xs font-semibold text-destructive">Motivo: {c.answer_note}. Corrija na portaria em "Caixa".</div>}
    </li>
  );
}

function MethodsEditor({ jobId, methods, onClose }: { jobId: string; methods: string[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [list, setList] = useState<string[]>(methods);
  const [busy, setBusy] = useState(false);
  async function save() {
    const clean = cleanMethods(list);
    if (!clean.length) { toast.error("Cadastre pelo menos uma forma de pagamento"); return; }
    setBusy(true);
    const { error } = await supabase.rpc("set_job_register_methods", { _job: jobId, _methods: clean });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    void qc.invalidateQueries({ queryKey: ["job-register", jobId] });
    onClose();
  }
  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Formas de pagamento</DialogTitle>
          <DialogDescription>Aparecem iguais para todos os caixas do evento. "Dinheiro" é conferido com o troco.</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          {list.map((m, i) => (
            <div key={i} className="flex gap-2">
              <Input value={m} maxLength={30} onChange={(e) => setList(list.map((x, k) => (k === i ? e.target.value : x)))} aria-label={`Forma ${i + 1}`} />
              <Button size="icon" variant="ghost" onClick={() => setList(list.filter((_, k) => k !== i))} aria-label={`Remover ${m}`}><Trash2 /></Button>
            </div>
          ))}
          {list.length < 10 && <Button size="sm" variant="outline" onClick={() => setList([...list, ""])}><Plus /> Adicionar forma</Button>}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy}>Cancelar</Button>
          <Button onClick={() => void save()} disabled={busy}>{busy ? "Salvando…" : "Salvar"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Gate: type one person's closing for today. */
export function CloseRegisterDialog({ jobId, person, reg, change: changeProp, onClose }: {
  jobId: string; person: RegisterPerson; reg: JobRegister; change?: number; onClose: () => void;
}) {
  const qc = useQueryClient();
  const change = Number(changeProp ?? person.change ?? 0);
  const prev = reg.closings.filter((c) => c.booking_id === person.booking_id && c.day_no === person.day_no)[0];
  const [typed, setTyped] = useState<Record<string, string>>(() =>
    Object.fromEntries((prev?.amounts ?? []).filter((l) => Number(l.amount) > 0).map((l) => [l.method, String(l.amount).replace(".", ",")])));
  const [counted, setCounted] = useState(prev?.cash_counted != null ? String(prev.cash_counted).replace(".", ",") : "");
  const [note, setNote] = useState(prev?.note ?? "");
  const [busy, setBusy] = useState(false);
  const t = closingTotals(reg.methods, typed, change, counted);
  const hasCash = reg.methods.some((m) => /dinheiro|esp[ée]cie/i.test(m));
  const dif = differenceText(t.difference);
  const locked = prev?.status === "aceito";

  async function save() {
    if (t.invalid) { toast.error("Confira os valores digitados"); return; }
    const amounts = Object.fromEntries(reg.methods.map((m) => [m, closingTotals([m], typed, 0, "").total]));
    setBusy(true);
    const { error } = await supabase.rpc("close_register", {
      _booking: person.booking_id, _amounts: amounts,
      ...(counted.trim() ? { _cash_counted: parseMoney(counted) } : {}),
      ...(note.trim() ? { _note: note.trim() } : {}),
    });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(`Vendas de ${person.name.split(" ")[0]}: ${money(t.total)}. A pessoa confere no app.`);
    for (const key of ["job-register", "job-commissions"]) void qc.invalidateQueries({ queryKey: [key, jobId] });
    void qc.invalidateQueries({ queryKey: ["payment-board"] });
    onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="max-h-[92dvh] max-w-sm overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Fechar caixa · {person.name.split(" ")[0]}</DialogTitle>
          <DialogDescription>
            {person.role_label}{person.day_no > 1 ? ` · dia ${person.day_no}` : ""}. Digite o total de cada forma de pagamento.
            {prev && !locked ? " Já existe um fechamento: salvar substitui e pede o aceite de novo." : ""}
          </DialogDescription>
        </DialogHeader>
        {locked ? (
          <p className="rounded-xl bg-success-soft p-3 text-sm font-semibold text-success">Este fechamento já foi aceito ({money(prev.total)}). Não dá para mudar.</p>
        ) : (
          <div className="space-y-3">
            {reg.methods.map((m) => (
              <label key={m} className="flex items-center gap-3">
                <span className="w-24 shrink-0 text-sm font-semibold">{m}</span>
                <Input inputMode="decimal" placeholder="0,00" value={typed[m] ?? ""} onChange={(e) => setTyped({ ...typed, [m]: e.target.value })} className="text-right tabular-nums" />
              </label>
            ))}
            <div className="flex justify-between rounded-xl bg-muted p-3 font-extrabold"><span>Total vendido</span><span className="tabular-nums">{money(t.total)}</span></div>
            {hasCash && (
              <div className="space-y-2 rounded-xl border p-3 text-sm">
                <div className="flex justify-between"><span className="text-muted-foreground">Troco entregue (kit)</span><span className="tabular-nums">{money(change)}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Vendas em dinheiro</span><span className="tabular-nums">{money(t.cash)}</span></div>
                <div className="flex justify-between font-bold"><span>Deve voltar em dinheiro</span><span className="tabular-nums">{money(t.expected)}</span></div>
                <label className="flex items-center gap-3 pt-1">
                  <span className="shrink-0 font-semibold">Dinheiro contado</span>
                  <Input inputMode="decimal" placeholder="opcional" value={counted} onChange={(e) => setCounted(e.target.value)} className="text-right tabular-nums" />
                </label>
                {dif && <div className={cn("rounded-lg px-2 py-1 font-bold", TONE[dif.tone])}>{dif.text}</div>}
              </div>
            )}
            <Textarea placeholder="Observação (opcional)" maxLength={200} value={note} onChange={(e) => setNote(e.target.value)} rows={2} />
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy}>{locked ? "Fechar" : "Cancelar"}</Button>
          {!locked && <Button onClick={() => void save()} disabled={busy || t.invalid}>{busy ? "Salvando…" : "Fechar caixa"}</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function useMyRegisterPending() {
  return useQuery({
    queryKey: ["my-register-pending"],
    refetchInterval: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_register_pending");
      if (error) return new Map<string, number>();
      return new Map((data ?? []).map((r) => [r.booking_id, r.closings]));
    },
  });
}

/** Worker: "Confira o fechamento do seu caixa" on the agenda card. */
export function MyRegisterButton({ bookingId }: { bookingId: string }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [contest, setContest] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const list = useQuery({
    queryKey: ["my-register", bookingId],
    enabled: open,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_register_closings", { _booking: bookingId });
      if (error) throw error;
      return (data ?? []) as unknown as (Omit<Closing, "booking_id"> & { amounts: ClosingLine[] })[];
    },
  });
  const c = list.data?.find((x) => x.status === "aguardando");
  async function answer(accept: boolean) {
    if (!c) return;
    if (!accept && reason.trim().length < 3) { toast.error("Conte o que está errado"); return; }
    setBusy(true);
    const { error } = await supabase.rpc("answer_register_closing", { _closing: c.id, _accept: accept, ...(accept ? {} : { _note: reason.trim() }) });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(accept ? "Fechamento aceito" : "Contestação enviada para a empresa");
    void qc.invalidateQueries({ queryKey: ["my-register-pending"] });
    void qc.invalidateQueries({ queryKey: ["my-register", bookingId] });
    setOpen(false);
  }
  const dif = c ? differenceText(c.difference) : null;
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-cta-soft px-2 py-1 text-sm font-bold text-cta-ink">
        <Calculator className="size-4" /> Caixa: confira o fechamento
      </button>
      <Dialog open={open} onOpenChange={(o) => { if (!busy) { setOpen(o); setContest(false); } }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Fechamento do seu caixa{c && c.day_no > 1 ? ` · dia ${c.day_no}` : ""}</DialogTitle>
            <DialogDescription>Confira com o relatório da maquininha e o dinheiro entregue. Se algo estiver errado, conteste e diga o quê.</DialogDescription>
          </DialogHeader>
          {c ? (
            <div className="space-y-2 text-sm">
              <ul className="divide-y rounded-xl border">
                {c.amounts.map((l) => <li key={l.method} className="flex justify-between p-2.5"><span>{l.method}</span><span className="tabular-nums">{money(l.amount)}</span></li>)}
                <li className="flex justify-between p-2.5 font-extrabold"><span>Total</span><span className="tabular-nums">{money(c.total)}</span></li>
              </ul>
              {c.cash_counted != null && (
                <p className="text-muted-foreground">Dinheiro: troco {money(c.change_given)} + vendas {money(c.cash_sales)} = {money(Number(c.change_given) + Number(c.cash_sales))}; contado {money(c.cash_counted)}.</p>
              )}
              {dif && <div className={cn("rounded-lg px-2 py-1 font-bold", TONE[dif.tone])}>{dif.text}</div>}
              {c.note && <p className="text-muted-foreground">Obs.: {c.note}</p>}
              {contest && <Textarea autoFocus placeholder="O que está errado? Ex.: o Pix foi R$ 1.000" maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} rows={3} />}
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">{list.isLoading ? "Carregando…" : "Nada para conferir."}</p>
          )}
          <DialogFooter>
            {contest ? (
              <>
                <Button variant="ghost" onClick={() => setContest(false)} disabled={busy}>Voltar</Button>
                <Button variant="destructive" onClick={() => void answer(false)} disabled={busy}>Enviar contestação</Button>
              </>
            ) : (
              <>
                <Button variant="ghost" onClick={() => setContest(true)} disabled={busy || !c}>Contestar</Button>
                <Button variant="cta" onClick={() => void answer(true)} disabled={busy || !c}>{busy ? "Enviando…" : "Aceito"}</Button>
              </>
            )}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

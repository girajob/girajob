import { createFileRoute } from "@tanstack/react-router";
import { moneyNumber } from "@/lib/masks";
import { MoneyInput } from "@/components/money-input";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Gift, Medal as MedalIcon, Trophy } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState, Field, PageHeader, Spinner } from "@/components/gj";
import { brl, errMsg, fmtDate } from "@/lib/format";
import { badges, medal, ranked, score, type RankRow, type SortKey } from "@/lib/ranking";

export const Route = createFileRoute("/_authenticated/admin/ranking")({
  head: () => ({ meta: [{ title: "Ranking de profissionais — GiraJob" }] }),
  component: Ranking,
});

const PERIODS = [{ v: "30", l: "30 dias" }, { v: "90", l: "90 dias" }, { v: "365", l: "12 meses" }, { v: "", l: "Desde o início" }];
const SORTS: { v: SortKey; l: string }[] = [{ v: "score", l: "Pontuação" }, { v: "events", l: "Eventos" }, { v: "compliments", l: "Elogios" }, { v: "teams", l: "Equipes" }, { v: "referrals", l: "Indicações" }];
const KINDS = [{ v: "brinde", l: "Brinde / presente" }, { v: "dinheiro", l: "Valor em dinheiro" }, { v: "destaque", l: "Destaque / medalha" }, { v: "outro", l: "Outro" }];
const sel = "h-10 rounded-md border bg-background px-3 text-sm";

function Ranking() {
  const [period, setPeriod] = useState("90");
  const [city, setCity] = useState("");
  const [sort, setSort] = useState<SortKey>("score");
  const [giving, setGiving] = useState<RankRow | null>(null);
  const q = useQuery({
    queryKey: ["admin-pro-ranking", period, city.trim().toLowerCase()],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_pro_ranking", { ...(period ? { _days: Number(period) } : {}), ...(city.trim() ? { _city: city.trim() } : {}) });
      if (error) throw error;
      return (data ?? []) as RankRow[];
    },
  });
  const rows = useMemo(() => ranked(q.data ?? [], sort).slice(0, 100), [q.data, sort]);

  return (
    <div className="space-y-6">
      <PageHeader title="Ranking de profissionais" subtitle="Quem mais trabalhou, foi elogiado, está nas equipes das empresas e trouxe gente. Reconheça os melhores com um prêmio." />
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Período"><select className={sel} value={period} onChange={(e) => setPeriod(e.target.value)}>{PERIODS.map((p) => <option key={p.v} value={p.v}>{p.l}</option>)}</select></Field>
        <Field label="Cidade"><Input value={city} onChange={(e) => setCity(e.target.value)} placeholder="Todas" className="w-44" /></Field>
        <Field label="Ordenar por"><select className={sel} value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>{SORTS.map((s) => <option key={s.v} value={s.v}>{s.l}</option>)}</select></Field>
      </div>
      <p className="text-xs text-muted-foreground">Pontos: evento 10 · elogio 15 · empresa que colocou na equipe 20 · amigo indicado que trabalhou 10 (indicado 2) · nota média 4,5+ 20 · ocorrência confirmada −30 · falta −40. Medalha por eventos: Bronze 5, Prata 15, Ouro 30, Diamante 60 (cai um nível com 3 faltas ou ocorrências). Equipes e indicações contam desde o início.</p>
      {q.isLoading ? <Spinner /> : q.isError ? <p role="alert" className="text-destructive">Não foi possível carregar o ranking.</p> : !rows.length ? (
        <EmptyState icon={Trophy} title="Ninguém trabalhou nesse período" text="Mude o período ou a cidade." />
      ) : (
        <ol className="space-y-2">
          {rows.map((r, i) => {
            const m = medal(r);
            const b = badges(r);
            return (
              <li key={r.professional_id} className="grid grid-cols-[2.5rem_minmax(0,1fr)] gap-3 rounded-2xl border bg-card p-4 shadow-card sm:grid-cols-[2.5rem_minmax(0,1fr)_auto]">
                <span className={`grid size-10 place-items-center rounded-full font-display text-lg font-extrabold ${i < 3 ? "bg-cta text-white" : "bg-muted"}`}>{i + 1}</span>
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 font-extrabold">
                    {r.full_name ?? "Profissional"}
                    <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-bold text-white" style={{ background: m.color }}><MedalIcon className="size-3.5" /> {m.label}</span>
                    <span className="text-sm font-semibold text-muted-foreground">{score(r)} pts</span>
                  </p>
                  <p className="text-sm text-muted-foreground">{r.city ? `${r.city}${r.state ? `/${r.state}` : ""} · ` : ""}na GiraJob desde {fmtDate(r.member_since)}{r.last_event ? ` · último evento ${fmtDate(r.last_event)}` : ""}</p>
                  <p className="mt-1 text-sm">
                    <strong>{r.events}</strong> eventos · <strong>{r.compliments}</strong> elogios · nota <strong>{r.rating ?? "—"}</strong>{Number(r.ratings) ? ` (${r.ratings})` : ""} · <strong>{r.teams}</strong> {Number(r.teams) === 1 ? "empresa" : "empresas"} na equipe · <strong>{r.referrals}</strong> indicados ({r.referrals_worked} trabalharam)
                    {Number(r.no_shows) + Number(r.incidents) > 0 && <span className="text-destructive"> · {r.no_shows} faltas · {r.incidents} ocorrências</span>}
                  </p>
                  {!!b.length && <div className="mt-1.5 flex flex-wrap gap-1">{b.map((x) => <span key={x} className="rounded-full bg-primary-soft px-2 py-0.5 text-xs font-semibold text-primary">{x}</span>)}</div>}
                  {Number(r.rewards) > 0 && <p className="mt-1 text-xs text-muted-foreground">{r.rewards} {Number(r.rewards) === 1 ? "prêmio" : "prêmios"} recebidos · último em {fmtDate(r.last_reward!)}</p>}
                </div>
                <div className="col-span-2 flex items-start sm:col-span-1">
                  <Button size="sm" variant="cta" onClick={() => setGiving(r)}><Gift /> Dar prêmio</Button>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {giving && <RewardDialog row={giving} onClose={() => setGiving(null)} />}
    </div>
  );
}

function RewardDialog({ row, onClose }: { row: RankRow; onClose: () => void }) {
  const qc = useQueryClient();
  const [kind, setKind] = useState("brinde");
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const history = useQuery({
    queryKey: ["admin-pro-rewards", row.professional_id],
    queryFn: async () => { const { data, error } = await supabase.rpc("admin_pro_rewards", { _pro: row.professional_id }); if (error) throw error; return data ?? []; },
  });
  async function give() {
    setBusy(true);
    const { error } = await supabase.rpc("admin_give_reward", {
      _pro: row.professional_id, _kind: kind, _title: title.trim(),
      ...(kind === "dinheiro" ? { _amount: moneyNumber(amount) } : {}), ...(note.trim() ? { _note: note.trim() } : {}),
    });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(`${(row.full_name ?? "A pessoa").split(" ")[0]} foi avisada do prêmio`);
    void qc.invalidateQueries({ queryKey: ["admin-pro-ranking"] });
    onClose();
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Prêmio para {row.full_name ?? "profissional"}</DialogTitle>
          <DialogDescription>A pessoa recebe um aviso no celular. Se for brinde ou dinheiro, a entrega é feita por fora; aqui fica o registro.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <Field label="Tipo"><select className={`${sel} w-full`} value={kind} onChange={(e) => setKind(e.target.value)}>{KINDS.map((k) => <option key={k.v} value={k.v}>{k.l}</option>)}</select></Field>
          <Field label="O que ela vai ganhar"><Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} placeholder="Ex.: Camiseta GiraJob, Destaque do mês, Bônus de fim de ano" /></Field>
          {kind === "dinheiro" && <Field label="Valor (R$)"><MoneyInput value={amount} onValueChange={setAmount} className="w-36" /></Field>}
          <Field label="Anotação interna (opcional)"><Textarea value={note} onChange={(e) => setNote(e.target.value)} rows={2} maxLength={500} placeholder="Ex.: Pix enviado em 10/12" /></Field>
          {!!history.data?.length && (
            <div className="rounded-xl bg-muted p-3 text-sm">
              <p className="mb-1 font-semibold">Prêmios anteriores</p>
              <ul className="space-y-0.5">{history.data.map((h) => <li key={h.id}>{fmtDate(h.created_at)} · {h.title}{h.amount ? ` (${brl(h.amount)})` : ""}</li>)}</ul>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button variant="cta" disabled={busy || title.trim().length < 2 || (kind === "dinheiro" && !amount.trim())} onClick={() => void give()}><Gift /> Dar prêmio</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

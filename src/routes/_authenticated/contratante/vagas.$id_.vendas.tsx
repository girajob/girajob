import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, Check, FileUp, Star, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { EmptyState, PageHeader, Spinner } from "@/components/gj";
import { useMe } from "@/lib/session";
import { brl, errMsg, fmtDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  buildLines, FIELD_LABEL, findHeader, guessMapping, readSalesFile, suggestPerson,
  type Mapping, type SalesField,
} from "@/lib/sales-import";

export const Route = createFileRoute("/_authenticated/contratante/vagas/$id_/vendas")({
  head: () => ({ meta: [{ title: "Vendas do evento — GiraJob" }] }),
  component: EventSales,
});

type TeamMember = { booking_id: string; name: string; role_label: string | null; gross: number };

function EventSales() {
  const { id } = Route.useParams();
  const { data: me } = useMe();
  const [replacing, setReplacing] = useState(false);
  const job = useQuery({
    queryKey: ["sales-job", id],
    queryFn: async () => {
      const { data, error } = await supabase.from("jobs").select("id, title, starts_at, payer").eq("id", id).single();
      if (error) throw error;
      return data;
    },
  });
  const imp = useQuery({
    queryKey: ["sales-import", id],
    queryFn: async () => {
      const { data, error } = await supabase.from("sales_imports").select("id, file_name, source_format, has_hours, confirmed_at").eq("job_id", id).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const team = useQuery({
    queryKey: ["sales-team", id],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("job_payment_board", { _job: id });
      if (error) throw error;
      return ((data as unknown as { rows: TeamMember[] }).rows ?? []) as TeamMember[];
    },
  });

  if (job.isLoading || imp.isLoading || team.isLoading || !me) return <Spinner />;
  if (job.isError || !job.data) return <EmptyState icon={FileUp} title="Vaga não encontrada" />;
  const started = new Date(job.data.starts_at) <= new Date();
  const back = <Link to="/contratante/vagas/$id" params={{ id }} className="inline-flex items-center gap-1 text-sm font-semibold text-primary"><ArrowLeft className="size-4" /> {job.data.title} · {fmtDate(job.data.starts_at)}</Link>;

  if (!started) return <div className="space-y-4">{back}<EmptyState icon={FileUp} title="Importe as vendas depois que o evento começar" text="Quando o evento acontecer, envie aqui o relatório do seu sistema de vendas." /></div>;
  if (!imp.data || replacing) {
    return <div className="space-y-4">{back}<Uploader jobId={id} onDone={() => setReplacing(false)} onCancel={imp.data ? () => setReplacing(false) : undefined} /></div>;
  }
  if (!imp.data.confirmed_at) {
    return <div className="space-y-4">{back}<Linker importId={imp.data.id} fileName={imp.data.file_name} jobId={id} team={team.data ?? []} onReplace={() => setReplacing(true)} /></div>;
  }
  return (
    <div className="space-y-4">{back}
      <Analysis jobId={id} companyId={me.company?.id ?? ""} importInfo={imp.data} team={team.data ?? []} payer={job.data.payer} onReplace={() => setReplacing(true)} />
    </div>
  );
}

/* 1 · Read the file and say which column is which. */
function Uploader({ jobId, onDone, onCancel }: { jobId: string; onDone: () => void; onCancel?: (() => void) | undefined }) {
  const qc = useQueryClient();
  const [file, setFile] = useState<{ name: string; format: "xlsx" | "csv" | "pdf"; rows: unknown[][] } | null>(null);
  const [header, setHeader] = useState(0);
  const [map, setMap] = useState<Mapping>({});
  const [busy, setBusy] = useState(false);

  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    if (f.size > 10 * 1024 * 1024) { toast.error("O arquivo pode ter até 10 MB"); return; }
    setBusy(true);
    try {
      const read = await readSalesFile(f);
      if (!read.rows.length) { toast.error("Não achamos linhas neste arquivo"); return; }
      const h = findHeader(read.rows);
      setFile({ name: f.name, ...read }); setHeader(h); setMap(guessMapping(read.rows[h] ?? []));
    } catch (err) {
      toast.error(errMsg(err));
    } finally { setBusy(false); }
  }

  const built = useMemo(() => (file ? buildLines(file.rows, header, map) : { lines: [], hours: [] }), [file, header, map]);
  const columns = file ? Math.max(...file.rows.slice(header, header + 20).map((r) => r.length)) : 0;
  const hasPerson = map.person !== undefined || map.code !== undefined || map.cpf !== undefined;
  const hasMoney = map.total !== undefined || (map.method !== undefined && map.amount !== undefined) || (["debit", "credit", "cash", "pix"] as const).some((f) => map[f] !== undefined);

  async function send() {
    if (!file || !built.lines.length) return;
    setBusy(true);
    const { error } = await supabase.rpc("create_sales_import", {
      _job: jobId, _file_name: file.name, _format: file.format,
      _lines: built.lines as unknown as Json, _hours: built.hours as unknown as Json,
    });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success("Arquivo enviado. Agora ligue cada linha à sua equipe.");
    await qc.invalidateQueries({ queryKey: ["sales-import", jobId] });
    onDone();
  }

  function setColumn(col: number, field: SalesField | "") {
    const next: Mapping = {};
    for (const [f, c] of Object.entries(map) as [SalesField, number][]) if (c !== col && f !== field) next[f] = c;
    if (field) next[field] = col;
    setMap(next);
  }
  const fieldOf = (col: number) => (Object.entries(map).find(([, c]) => c === col)?.[0] ?? "") as SalesField | "";

  return (
    <div className="space-y-4">
      <PageHeader title="Importar vendas" subtitle="Envie o relatório do seu sistema de vendas (Excel, CSV ou PDF). Ligamos cada linha a uma pessoa da sua equipe." />
      <label className="flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-primary/30 bg-primary-soft/40 px-4 py-8 text-center">
        <FileUp className="size-8 text-primary" />
        <span className="font-bold">{busy ? "Lendo o arquivo…" : file ? `Trocar arquivo (${file.name})` : "Escolher arquivo"}</span>
        <span className="text-sm text-muted-foreground">Relatório por pessoa ou por venda. Até 10 MB.</span>
        <input type="file" accept=".xlsx,.csv,.txt,.pdf" className="sr-only" onChange={pick} disabled={busy} />
      </label>
      {onCancel && !file && <Button variant="ghost" onClick={onCancel}>Voltar para a análise</Button>}
      {file && (
        <>
          <section className="space-y-3 rounded-2xl border bg-card p-4 shadow-card">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h2 className="font-bold">Qual coluna é o quê?</h2>
                <p className="text-sm text-muted-foreground">Já adivinhamos pelo cabeçalho. Confira e corrija se precisar.{file.format === "pdf" ? " PDF de sistema funciona melhor que PDF escaneado." : ""}</p>
              </div>
              <label className="flex items-center gap-2 text-sm">Cabeçalho na linha
                <Input type="number" min={1} max={file.rows.length} value={header + 1} onChange={(e) => { const h = Math.max(0, Number(e.target.value) - 1); setHeader(h); setMap(guessMapping(file.rows[h] ?? [])); }} className="h-9 w-20" />
              </label>
            </div>
            <div className="overflow-x-auto">
              <table className="min-w-full text-sm">
                <thead>
                  <tr>{Array.from({ length: columns }, (_, c) => (
                    <th key={c} className="min-w-36 p-1 text-left align-bottom">
                      <select aria-label={`Coluna ${c + 1}`} value={fieldOf(c)} onChange={(e) => setColumn(c, e.target.value as SalesField | "")}
                        className={cn("h-9 w-full rounded-lg border px-2 text-xs font-semibold", fieldOf(c) ? "border-primary bg-primary-soft text-primary" : "border-input bg-card")}>
                        <option value="">Não usar</option>
                        {(Object.keys(FIELD_LABEL) as SalesField[]).map((f) => <option key={f} value={f}>{FIELD_LABEL[f]}</option>)}
                      </select>
                    </th>
                  ))}</tr>
                </thead>
                <tbody>
                  {file.rows.slice(header, header + 7).map((r, i) => (
                    <tr key={i} className={cn("border-t", i === 0 && "font-semibold text-muted-foreground")}>
                      {Array.from({ length: columns }, (_, c) => <td key={c} className="max-w-48 truncate p-1.5">{String(r[c] ?? "")}</td>)}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-sidebar p-4 text-sidebar-foreground">
            <div>
              <div className="font-bold">{built.lines.length} {built.lines.length === 1 ? "pessoa" : "pessoas"} · {brl(built.lines.reduce((s, l) => s + l.total, 0))}</div>
              <div className="text-sm opacity-75">{!hasPerson ? "Escolha a coluna da pessoa (nome, código ou CPF)." : !hasMoney ? "Escolha a coluna do total ou das formas de pagamento." : built.hours.length ? "Com horário: o gráfico de pico vai aparecer." : "Sem horário: a análise mostra só os totais por pessoa."}</div>
            </div>
            <Button variant="cta" disabled={busy || !hasPerson || !hasMoney || !built.lines.length} onClick={send}>{busy ? "Enviando…" : "Enviar e ligar à equipe"}</Button>
          </section>
        </>
      )}
    </div>
  );
}

type LineRow = { id: string; label: string; code: string | null; total: number; debit: number; credit: number; cash: number; pix: number; booking_id: string | null; matched_by: string | null; ignored: boolean };

/* 2 · Link each line to someone of the team (or ignore it). */
function Linker({ importId, fileName, jobId, team, onReplace }: { importId: string; fileName: string; jobId: string; team: TeamMember[]; onReplace: () => void }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [declined, setDeclined] = useState<Record<string, boolean>>({});
  const lines = useQuery({
    queryKey: ["sales-lines", importId],
    queryFn: async () => {
      const { data, error } = await supabase.from("sales_lines").select("id, label, code, total, debit, credit, cash, pix, booking_id, matched_by, ignored").eq("import_id", importId).order("position");
      if (error) throw error;
      return data as LineRow[];
    },
  });
  if (lines.isLoading) return <Spinner />;
  const rows = lines.data ?? [];
  const used = new Set(rows.map((r) => r.booking_id).filter(Boolean));
  const pending = rows.filter((r) => !r.booking_id && !r.ignored).length;
  const nameOf = (b: string | null) => team.find((t) => t.booking_id === b);

  async function link(line: string, booking: string | null, ignore = false) {
    setBusy(true);
    const { error } = await supabase.rpc("link_sales_line", { _line: line, ...(booking ? { _booking: booking } : {}), _ignore: ignore });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    qc.invalidateQueries({ queryKey: ["sales-lines", importId] });
  }
  async function confirm() {
    setBusy(true);
    const { error } = await supabase.rpc("confirm_sales_import", { _import: importId });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success("Pronto! Veja a análise da sua equipe.");
    qc.invalidateQueries({ queryKey: ["sales-import", jobId] });
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Ligar à equipe" subtitle={`${fileName} · ${rows.length} linhas · ${brl(rows.reduce((s, r) => s + Number(r.total), 0))}`}
        action={<Button variant="outline" onClick={onReplace}>Trocar arquivo</Button>} />
      <div className="space-y-2">
        {rows.map((r) => {
          const who = nameOf(r.booking_id);
          const free = team.filter((t) => !used.has(t.booking_id));
          const sug = !r.booking_id && !r.ignored && !declined[r.id] ? suggestPerson(r.label, free) : null;
          return (
            <div key={r.id} className={cn("flex flex-wrap items-center gap-3 rounded-2xl border bg-card p-3 shadow-card", !r.booking_id && !r.ignored && "border-warning/50 bg-warning-soft/40")}>
              <div className="min-w-0 flex-1">
                <div className="font-bold">{r.label}</div>
                <div className="text-xs text-muted-foreground">{r.code ? `${r.code} · ` : ""}débito {brl(r.debit)} · crédito {brl(r.credit)} · dinheiro {brl(r.cash)} · Pix {brl(r.pix)}</div>
              </div>
              <div className="font-display text-lg font-extrabold">{brl(r.total)}</div>
              <div className="flex min-w-64 flex-wrap items-center justify-end gap-2">
                {r.booking_id ? (
                  <>
                    <span className="inline-flex items-center gap-1 rounded-md bg-success-soft px-2 py-1 text-xs font-bold text-success"><Check className="size-3.5" />{who?.name ?? "Equipe"}</span>
                    <span className="text-xs text-muted-foreground">{r.matched_by === "cpf" ? "pelo CPF" : r.matched_by === "codigo" ? "código já ligado antes" : "escolhido por você"}</span>
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => link(r.id, null)}>Desfazer</Button>
                  </>
                ) : r.ignored ? (
                  <>
                    <span className="text-xs text-muted-foreground">Ignorada</span>
                    <Button size="sm" variant="ghost" disabled={busy} onClick={() => link(r.id, null)}>Desfazer</Button>
                  </>
                ) : sug ? (
                  <>
                    <span className="text-sm">Parece <strong>{sug.name}</strong>?</span>
                    <Button size="sm" disabled={busy} onClick={() => link(r.id, sug.booking_id)}>Sim</Button>
                    <Button size="sm" variant="outline" disabled={busy} onClick={() => setDeclined({ ...declined, [r.id]: true })}>Não</Button>
                  </>
                ) : (
                  <select aria-label={`Quem é ${r.label}`} disabled={busy} defaultValue="" className="h-9 rounded-lg border border-input bg-card px-2 text-sm"
                    onChange={(e) => { const v = e.target.value; if (v === "__ignore") void link(r.id, null, true); else if (v) void link(r.id, v); }}>
                    <option value="">Escolha quem é…</option>
                    {free.map((t) => <option key={t.booking_id} value={t.booking_id}>{t.name}{t.role_label ? ` · ${t.role_label}` : ""}</option>)}
                    <option value="__ignore">Ignorar esta linha</option>
                  </select>
                )}
              </div>
            </div>
          );
        })}
      </div>
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-sidebar p-4 text-sidebar-foreground">
        <div>
          <div className="font-bold">{rows.length - pending} de {rows.length} linhas resolvidas</div>
          <div className="text-sm opacity-75">{pending ? "Confirme as sugestões ou escolha quem é. Linha de supervisor ou caixa sem pessoa pode ser ignorada." : "Tudo ligado. O código de cada caixa fica lembrado para o próximo arquivo."}</div>
        </div>
        <Button variant="cta" disabled={busy || pending > 0} onClick={confirm}>Confirmar e ver análise</Button>
      </section>
      <p className="text-xs text-muted-foreground">O arquivo é só da sua empresa. Cada pessoa da equipe vê apenas o próprio bônus.</p>
    </div>
  );
}

type AnalysisRow = { booking_id: string; professional_id: string; name: string; role_label: string | null; worked_hours: number | null; debit: number; credit: number; cash: number; pix: number; other: number; total: number; prev_events: number; prev_per_hour: number | null; bonus_amount: number | null; bonus_pct: number | null };
const PAY_COLORS = { credit: "#5b12e0", debit: "#f07a2e", pix: "#1f8a55", cash: "#c0399f", other: "#8a8296" } as const;
const PAY_LABEL = { credit: "Crédito", debit: "Débito", pix: "Pix", cash: "Dinheiro", other: "Outros" } as const;

/* 3 · The analysis: totals, who is above average, peak hours, ranking and bonus. */
function Analysis({ jobId, companyId, importInfo, team, payer, onReplace }: {
  jobId: string; companyId: string; importInfo: { id: string; file_name: string; has_hours: boolean }; team: TeamMember[]; payer: string; onReplace: () => void;
}) {
  const qc = useQueryClient();
  const [sort, setSort] = useState<"total" | "hora">("total");
  const [editing, setEditing] = useState<string | null>(null);
  const [draft, setDraft] = useState("100");
  const [unit, setUnit] = useState<"brl" | "pct">("brl");
  const data = useQuery({
    queryKey: ["sales-analysis", jobId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("sales_team_analysis", { _job: jobId });
      if (error) throw error;
      return data as unknown as AnalysisRow[];
    },
  });
  const hours = useQuery({
    queryKey: ["sales-hours", importInfo.id],
    enabled: importInfo.has_hours,
    queryFn: async () => {
      const { data, error } = await supabase.from("sales_hours").select("hour, amount").eq("import_id", importInfo.id);
      if (error) throw error;
      return data;
    },
  });
  const favs = useQuery({
    queryKey: ["company-favorites", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase.from("company_favorites").select("professional_id").eq("company_id", companyId);
      if (error) throw error;
      return new Set(data.map((f) => f.professional_id));
    },
  });
  if (data.isLoading) return <Spinner />;
  if (data.isError) return <p role="alert" className="text-sm text-destructive">Não foi possível montar a análise agora.</p>;
  const rows = data.data ?? [];
  const total = rows.reduce((s, r) => s + Number(r.total), 0);
  const workedTotal = rows.reduce((s, r) => s + Number(r.worked_hours ?? 0), 0);
  const perHour = (r: AnalysisRow) => (r.worked_hours ? Number(r.total) / Number(r.worked_hours) : null);
  const avg = workedTotal ? rows.filter((r) => r.worked_hours).reduce((s, r) => s + Number(r.total), 0) / workedTotal : null;
  const split = (["credit", "debit", "pix", "cash", "other"] as const).map((k) => ({ k, v: rows.reduce((s, r) => s + Number(r[k]), 0) })).filter((p) => p.v > 0);
  const byTotal = [...rows].sort((a, b) => Number(b.total) - Number(a.total));
  const byHour = [...rows].filter((r) => perHour(r) !== null).sort((a, b) => perHour(b)! - perHour(a)!);
  const ranked = sort === "total" ? byTotal : [...byHour, ...rows.filter((r) => perHour(r) === null)];
  const maxPh = Math.max(1, ...byHour.map((r) => perHour(r)!));
  const hourRows = (hours.data ?? []).map((h) => ({ hour: h.hour, amount: Number(h.amount) }))
    .sort((a, b) => ((a.hour + 18) % 24) - ((b.hour + 18) % 24));
  const maxHour = Math.max(1, ...hourRows.map((h) => h.amount));
  const peak = [...hourRows].sort((a, b) => b.amount - a.amount).slice(0, 3);
  const peakShare = total ? Math.round(peak.reduce((s, h) => s + h.amount, 0) / hourRows.reduce((s, h) => s + h.amount, 0) * 100) : 0;
  const insight = (() => {
    const t = byTotal.findIndex((r) => r === byHour[0]);
    if (byHour.length > 2 && t > 0) return `${byHour[0]!.name} ficou em ${t + 1}º lugar no total, mas em 1º na venda por hora: ${brl(perHour(byHour[0]!))} por hora.`;
    for (const r of byHour.slice(1, 3)) {
      const ti = byTotal.indexOf(r), hi = byHour.indexOf(r);
      if (ti - hi >= 2) return `${r.name} ficou em ${ti + 1}º lugar no total, mas em ${hi + 1}º na venda por hora (${brl(perHour(r))}). Com mais horas de caixa, tende a subir no ranking.`;
    }
    return null;
  })();
  const bonusSum = rows.reduce((s, r) => s + Number(r.bonus_amount ?? 0), 0);

  async function saveBonus(r: AnalysisRow, amount: number, pct: number | null) {
    const { error } = await supabase.rpc("set_booking_bonus", { _booking: r.booking_id, _amount: amount, ...(pct ? { _pct: pct } : {}) });
    if (error) { toast.error(errMsg(error)); return; }
    setEditing(null);
    toast.success(amount > 0 ? `Bônus de ${brl(amount)} para ${r.name}` : "Bônus retirado");
    qc.invalidateQueries({ queryKey: ["sales-analysis", jobId] });
  }
  async function toggleFav(r: AnalysisRow) {
    const on = favs.data?.has(r.professional_id);
    const { error } = on
      ? await supabase.from("company_favorites").delete().eq("company_id", companyId).eq("professional_id", r.professional_id)
      : await supabase.from("company_favorites").insert({ company_id: companyId, professional_id: r.professional_id });
    if (error) { toast.error(errMsg(error)); return; }
    qc.invalidateQueries({ queryKey: ["company-favorites", companyId] });
  }

  return (
    <div className="space-y-4">
      <PageHeader title="Análise dos caixas" subtitle={`${rows.length} pessoas · vendas importadas de ${importInfo.file_name}`}
        action={<Button variant="outline" onClick={onReplace}>Trocar arquivo</Button>} />
      <div className="flex flex-wrap gap-4">
        <section className="flex-[1_1_240px] rounded-2xl bg-sidebar p-5 text-sidebar-foreground">
          <div className="text-sm opacity-75">Vendido pela equipe</div>
          <div className="font-display text-4xl font-extrabold text-[#f5c142]">{brl(total)}</div>
          {avg && <div className="mt-1 text-sm opacity-75">{brl(avg)} por hora de caixa · {Math.floor(workedTotal)}h{String(Math.round((workedTotal % 1) * 60)).padStart(2, "0")} trabalhadas</div>}
        </section>
        <section className="flex-[2_1_420px] space-y-3 rounded-2xl border bg-card p-5 shadow-card">
          <div className="font-semibold">Como pagaram</div>
          <div className="flex h-3.5 gap-0.5 overflow-hidden rounded-full" role="img" aria-label={split.map((p) => `${PAY_LABEL[p.k]} ${Math.round(p.v / total * 100)}%`).join(", ")}>
            {split.map((p) => <span key={p.k} style={{ width: `${p.v / total * 100}%`, background: PAY_COLORS[p.k] }} />)}
          </div>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {split.map((p) => (
              <div key={p.k}>
                <div className="flex items-center gap-1.5 text-xs text-muted-foreground"><span className="size-2.5 rounded-sm" style={{ background: PAY_COLORS[p.k] }} />{PAY_LABEL[p.k]}</div>
                <div className="font-bold">{brl(p.v)} <span className="text-xs font-normal text-muted-foreground">{Math.round(p.v / total * 100)}%</span></div>
              </div>
            ))}
          </div>
        </section>
      </div>
      {insight && <p className="rounded-xl bg-primary-soft px-4 py-3 text-sm text-primary">{insight}</p>}
      <div className="flex flex-wrap gap-4">
        {avg && byHour.length > 1 && (
          <section className="min-w-0 flex-[1_1_420px] space-y-3 rounded-2xl border bg-card p-5 shadow-card">
            <div>
              <h2 className="font-semibold">Quem está acima da média</h2>
              <p className="text-sm text-muted-foreground">Venda por hora de cada pessoa. A linha é a média da equipe ({brl(avg)}/h): {byHour.filter((r) => perHour(r)! >= avg).length} de {byHour.length} ficaram acima.</p>
            </div>
            <div className="relative space-y-1.5 pt-4">
              <span aria-hidden="true" className="absolute inset-y-0 border-l-2 border-dashed border-foreground/50" style={{ left: `calc(110px + (100% - 174px) * ${avg / maxPh})` }} />
              {byHour.map((r) => (
                <div key={r.booking_id} title={`${r.name}: ${brl(perHour(r))} por hora`} className="grid grid-cols-[110px_1fr_64px] items-center text-sm">
                  <span className="truncate pr-2">{r.name}</span>
                  <span className="h-4 rounded bg-muted"><span className="block h-4 rounded-r" style={{ width: `${perHour(r)! / maxPh * 100}%`, background: perHour(r)! >= avg ? "#5b12e0" : "#c4a6f7" }} /></span>
                  <strong className="text-right">{brl(perHour(r)).replace(",00", "")}</strong>
                </div>
              ))}
            </div>
          </section>
        )}
        {hourRows.length > 1 && (
          <section className="min-w-0 flex-[1_1_420px] space-y-3 rounded-2xl border bg-card p-5 shadow-card">
            <div>
              <h2 className="font-semibold">Pico de vendas por horário</h2>
              <p className="text-sm text-muted-foreground">As 3 horas mais fortes ({peak.map((h) => `${h.hour}h`).join(", ")}) somaram {peakShare}% das vendas. É quando vale ter mais caixas abertos.</p>
            </div>
            <div className="flex h-48 items-end gap-1.5" role="img" aria-label="Vendas por hora do evento">
              {hourRows.map((h) => {
                const isPeak = peak.includes(h);
                return (
                  <div key={h.hour} title={`${h.hour}h: ${brl(h.amount)}`} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
                    <span className={cn("text-[10px] font-bold", isPeak ? "text-cta-ink" : "text-muted-foreground")}>{(h.amount / 1000).toFixed(1).replace(".", ",")}k</span>
                    <span className="w-full rounded-t" style={{ height: `${h.amount / maxHour * 85}%`, background: isPeak ? "#f07a2e" : "#e6dccb" }} />
                    <span className="text-[11px] text-muted-foreground">{h.hour}h</span>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </div>
      <section className="overflow-x-auto rounded-2xl border bg-card shadow-card">
        <div className="flex flex-wrap items-center justify-between gap-2 p-4">
          <h2 className="font-semibold">Ranking da equipe</h2>
          <div className="flex items-center gap-1.5 text-sm"><span className="text-muted-foreground">Ordenar por</span>
            {(["total", "hora"] as const).map((s) => (
              <button key={s} type="button" aria-pressed={sort === s} onClick={() => setSort(s)}
                className={cn("min-h-9 rounded-full border px-3 font-semibold", sort === s ? "border-foreground bg-foreground text-background" : "bg-card")}>
                {s === "total" ? "Total vendido" : "Venda por hora"}
              </button>
            ))}
          </div>
        </div>
        <div className="min-w-[900px]">
          {ranked.map((r, i) => {
            const ph = perHour(r);
            return (
              <div key={r.booking_id} className="grid grid-cols-[36px_1.5fr_0.6fr_0.9fr_0.8fr_1.1fr_1.3fr_1.7fr_44px] items-center gap-2.5 border-t px-4 py-2.5 text-sm">
                <span className={cn("grid size-7 place-items-center rounded-full text-xs font-extrabold", i === 0 ? "bg-[#f5c142]" : i === 1 ? "bg-[#d9d4e3]" : i === 2 ? "bg-[#e8b48a]" : "bg-muted")}>{i + 1}</span>
                <span><strong className="block">{r.name}</strong><span className="text-xs text-muted-foreground">{r.role_label ?? "Equipe"}</span></span>
                <span className="text-muted-foreground">{r.worked_hours ? `${Math.floor(r.worked_hours)}h${String(Math.round((r.worked_hours % 1) * 60)).padStart(2, "0")}` : "sem saída"}</span>
                <strong className="text-right">{brl(r.total)}</strong>
                <span className="text-right">{ph ? brl(ph) : "—"}<span className="block text-[11px] text-muted-foreground">por hora</span></span>
                <span className="flex items-center gap-1.5"><span className="h-1.5 flex-1 rounded-full bg-muted"><span className="block h-1.5 rounded-full bg-primary" style={{ width: `${Number(r.total) / Number(byTotal[0]!.total) * 100}%` }} /></span><span className="w-8 text-xs text-muted-foreground">{Math.round(Number(r.total) / total * 100)}%</span></span>
                <span className="text-xs text-muted-foreground">{r.prev_events ? `média ${brl(r.prev_per_hour)}/h em ${r.prev_events} ${r.prev_events === 1 ? "evento" : "eventos"}` : "1º evento com você"}</span>
                <span className="flex flex-wrap items-center gap-1.5">
                  {editing === r.booking_id ? (
                    <>
                      <Input type="number" min={0} aria-label="Bônus" value={draft} onChange={(e) => setDraft(e.target.value)} className="h-8 w-20" />
                      <Button size="sm" variant={unit === "brl" ? "secondary" : "outline"} onClick={() => { setUnit("brl"); setDraft("100"); }}>R$</Button>
                      <Button size="sm" variant={unit === "pct" ? "secondary" : "outline"} onClick={() => { setUnit("pct"); setDraft("2"); }}>% das vendas</Button>
                      {unit === "pct" && <span className="text-xs text-muted-foreground">= {brl(Math.round(Number(r.total) * (Number(draft) || 0)) / 100)}</span>}
                      <Button size="sm" variant="cta" onClick={() => {
                        const v = Number(draft) || 0;
                        void saveBonus(r, unit === "pct" ? Math.round(Number(r.total) * v) / 100 : v, unit === "pct" ? v : null);
                      }}>Salvar</Button>
                      <Button size="icon" variant="ghost" aria-label="Cancelar" onClick={() => setEditing(null)}><X className="size-4" /></Button>
                    </>
                  ) : r.bonus_amount ? (
                    <>
                      <span className="rounded-md bg-success-soft px-2 py-0.5 text-xs font-bold text-success">BÔNUS {r.bonus_pct ? `${r.bonus_pct}% das vendas · ` : "+"}{brl(r.bonus_amount)}</span>
                      <Button size="sm" variant="ghost" onClick={() => void saveBonus(r, 0, null)}>Tirar</Button>
                    </>
                  ) : payer === "company" ? (
                    <Button size="sm" variant="outline" onClick={() => { setEditing(r.booking_id); setDraft("100"); setUnit("brl"); }}>+ Bônus</Button>
                  ) : null}
                </span>
                <button type="button" aria-pressed={!!favs.data?.has(r.professional_id)} aria-label={`Minha equipe: ${r.name}`} title="Minha equipe" onClick={() => void toggleFav(r)}
                  className={cn("grid size-9 place-items-center rounded-xl border", favs.data?.has(r.professional_id) ? "border-[#f5c142] bg-warning-soft text-[#b06a12]" : "text-muted-foreground")}>
                  <Star className="size-4" fill={favs.data?.has(r.professional_id) ? "currentColor" : "none"} />
                </button>
              </div>
            );
          })}
        </div>
      </section>
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card p-4 shadow-card">
        <div className="min-w-0 flex-1">
          <div className="font-bold">{rows.filter((r) => r.bonus_amount).length} com bônus · {brl(bonusSum)} a mais</div>
          <p className="text-sm text-muted-foreground">
            {payer === "company"
              ? "O bônus é decisão sua: um valor fixo ou um percentual sobre o que a pessoa vendeu. Ele aparece na linha da pessoa em Pagamentos (diária + bônus) e no histórico dela. A pessoa recebe um aviso."
              : "Esta vaga é paga pela GiraJob: para dar bônus, fale com o suporte."}
          </p>
        </div>
        <Button asChild variant="cta"><Link to="/contratante/pagamentos">Ir para Pagamentos</Link></Button>
      </section>
    </div>
  );
}


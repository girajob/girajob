import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ArrowLeft, ClipboardList, DoorOpen, QrCode, Search, ShieldAlert, Users } from "lucide-react";
import { IncidentDialog } from "@/components/incidents";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { ExitDialog } from "@/components/early-exit";
import { Button } from "@/components/ui/button";
import { TeamMessageButton } from "@/components/team-message";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { EmptyState, PageHeader, Spinner } from "@/components/gj";
import { CheckinMethods } from "@/components/checkin-methods";
import { checkinBoardQuery } from "@/lib/checkin-queries";
import { jobQuery } from "@/lib/pro-queries";
import { arrivedLateBy, BOARD_COUNT_LABEL, BOARD_ORDER, BOARD_STATUS_LABEL, boardCounts, boardHint, boardMatches, GATE_DOCUMENTS, GATE_REASONS, whereLabel, type BoardStatus, type GateDocument } from "@/lib/checkin";
import { errMsg, fmtShift, fmtTime } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Database } from "@/integrations/supabase/types";

export const Route = createFileRoute("/_authenticated/contratante/vagas/$id_/checkin")({
  head: () => ({ meta: [{ title: "Check-in da vaga — GiraJob" }, { name: "description", content: "Acompanhe quem chegou, quem está a caminho, quem está atrasado e quem já saiu do seu evento." }, { property: "og:title", content: "Check-in da vaga — GiraJob" }, { property: "og:description", content: "Entradas e saídas da equipe do evento, por cargo." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: CheckinBoard,
});

type Row = Database["public"]["Functions"]["job_checkin_board"]["Returns"][number];
const TONE: Record<BoardStatus, string> = {
  na_porta: "bg-warning-soft text-warning",
  chegou: "bg-success-soft text-success",
  a_caminho: "bg-muted text-foreground",
  atrasado: "bg-destructive-soft text-destructive",
  saiu: "bg-primary-soft text-primary",
};
const chip = (on: boolean) => cn("rounded-full px-3 py-1.5 text-sm font-semibold", on ? "bg-primary text-primary-foreground" : "border bg-card");

/** Lower case without accents, for the name search. */
const plain = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

function CheckinBoard() {
  const { id } = Route.useParams();
  const job = useQuery(jobQuery(id));
  const board = useQuery(checkinBoardQuery(id));
  const [role, setRole] = useState("all");
  const [gate, setGate] = useState<Row | null>(null);
  const [early, setEarly] = useState<Row | null>(null);
  const leaves = useQuery({
    queryKey: ["job-leave-requests", id],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("job_leave_requests", { _job: id });
      if (error) throw error;
      return new Map((data ?? []).map((x) => [x.booking_id, x.note]));
    },
    refetchInterval: 20_000,
  });
  const [report, setReport] = useState<Row | null>(null);
  const rows = board.data ?? [];
  // One tab per role; older hires without a role share one tab.
  const roles = [...new Map(rows.map((r) => [r.job_role_id ?? "legacy", r.role_label ?? "Sem cargo"])).entries()];
  const [search, setSearch] = useState("");
  const [only, setOnly] = useState<BoardStatus | null>(null);
  const byRole = role === "all" ? rows : rows.filter((r) => (r.job_role_id ?? "legacy") === role);
  const counts = boardCounts(byRole);
  const needle = plain(search);
  const shown = byRole.filter((r) => (!only || boardMatches(r, only)) && (!needle || plain(r.professional_name ?? "").includes(needle)));

  return (
    <div className="space-y-5">
      <Link to="/contratante/vagas/$id" params={{ id }} className="inline-flex items-center gap-1 text-sm font-semibold text-primary"><ArrowLeft className="size-4" /> Voltar para a vaga</Link>
      <PageHeader title="Check-in" subtitle={job.data ? `${job.data.title} · ${fmtShift(job.data.starts_at, job.data.ends_at)}` : "Entradas e saídas da equipe"}
        action={
          <div className="flex flex-wrap gap-2">
            <Button asChild variant="outline"><Link to="/contratante/vagas/$id/presenca" params={{ id }}><ClipboardList /> Lista de presença</Link></Button>
            <Button asChild variant="cta"><Link to="/portaria/$job" params={{ job: id }}><QrCode /> Abrir portaria</Link></Button>
            <TeamMessageButton jobId={id} endsAt={job.data?.ends_at} />
          </div>
        } />
      {job.data && <CheckinMethods jobId={id} methods={(job.data as { checkin_methods?: string[] }).checkin_methods ?? ["qr", "codigo"]} gate={(job.data as { gate_validation?: boolean }).gate_validation ?? false} />}
      {board.isLoading ? <Spinner /> : board.isError ? (
        <p role="alert" className="text-destructive">Não foi possível carregar o check-in. <Button variant="ghost" onClick={() => void board.refetch()}>Tentar novamente</Button></p>
      ) : !rows.length ? (
        <EmptyState icon={Users} title="Ninguém contratado ainda" text="Quando você contratar a equipe, as entradas e saídas aparecem aqui." />
      ) : (
        <>
          <Tabs value={role} onValueChange={setRole}>
            <div className="overflow-x-auto pb-1">
              <TabsList aria-label="Cargos do evento" className="h-auto justify-start gap-1 bg-transparent">
                <TabsTrigger value="all">Todos <span className="ml-2 text-xs text-primary">{rows.length}</span></TabsTrigger>
                {roles.map(([key, label]) => (
                  <TabsTrigger key={key} value={key}>{label} <span className="ml-2 text-xs text-primary">{rows.filter((r) => (r.job_role_id ?? "legacy") === key).length}</span></TabsTrigger>
                ))}
              </TabsList>
            </div>
          </Tabs>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4" role="group" aria-label="Filtrar por situação">
            {BOARD_ORDER.map((s) => (
              <button type="button" key={s} aria-pressed={only === s} onClick={() => setOnly(only === s ? null : s)}
                className={cn("rounded-2xl p-4 text-left transition", TONE[s], only === s ? "ring-2 ring-foreground" : only ? "opacity-50" : "")}>
                <span className="block text-sm font-semibold">{BOARD_COUNT_LABEL[s]}</span>
                <span className="block text-3xl font-extrabold" data-testid={`count-${s}`}>{counts[s]}</span>
                {boardHint(s, counts) && <span className="block text-xs font-semibold opacity-80">{boardHint(s, counts)}</span>}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative min-w-56 flex-1">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar pelo nome" aria-label="Buscar pelo nome" className="pl-9" />
            </div>
            {(search || only) && <Button variant="ghost" size="sm" onClick={() => { setSearch(""); setOnly(null); }}>Limpar filtros</Button>}
            <span className="text-sm text-muted-foreground">{shown.length} de {byRole.length}</span>
          </div>
          {/* Phones: one card per person. */}
          <ul className="space-y-2 md:hidden">
            {!shown.length && <li className="rounded-2xl border bg-card p-4 text-center text-sm text-muted-foreground">Ninguém encontrado com esse filtro.</li>}
            {shown.map((r) => {
              const status = r.status as BoardStatus;
              const late = arrivedLateBy(r);
              return (
                <li key={r.booking_id} className="space-y-2 rounded-2xl border bg-card p-3 shadow-card">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-bold">{r.professional_name}</p>
                      <p className="text-sm text-muted-foreground">{r.role_label ?? "—"}</p>
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <span className={cn("inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold", TONE[status])}>{BOARD_STATUS_LABEL[status] ?? r.status}</span>
                      {late !== null && <span className={cn("inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold", TONE.atrasado)}>{late} min atrasado</span>}
                    </div>
                  </div>
                  <p className="text-sm">
                    {r.checked_in_at ? <>Entrou {fmtTime(r.checked_in_at)}{r.checked_out_at && <> · saiu {fmtTime(r.checked_out_at)}{r.out_method === "automatica" && <span className="text-muted-foreground"> (automática)</span>}</>}</> : <span className="text-muted-foreground">Previsto {fmtTime(r.starts_at)}</span>}
                    {r.checked_in_at && <span className="text-muted-foreground"> · {whereLabel(r)}</span>}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {!r.checked_out_at && <Button size="sm" variant="outline" className="flex-1" onClick={() => setGate(r)}><DoorOpen /> {r.checked_in_at ? "Saída pela portaria" : "Marcar pela portaria"}</Button>}
                    {r.checked_in_at && !r.checked_out_at && <Button size="sm" variant={leaves.data?.has(r.booking_id) ? "destructive" : "ghost"} className={leaves.data?.has(r.booking_id) ? "" : "text-destructive"} onClick={() => setEarly(r)}>{leaves.data?.has(r.booking_id) ? `Pediu para sair${leaves.data.get(r.booking_id) ? `: ${leaves.data.get(r.booking_id)}` : ""}` : "Saída antes do fim"}</Button>}
                    <Button size="sm" variant="ghost" className="flex-1" onClick={() => setReport(r)} aria-label={`Ocorrência ou elogio: ${r.professional_name}`}><ShieldAlert /> Ocorrência</Button>
                  </div>
                </li>
              );
            })}
          </ul>
          <div className="hidden overflow-x-auto rounded-2xl border bg-card shadow-card md:block">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-b text-xs uppercase tracking-wide text-muted-foreground">
                <tr><th className="p-3">Nome</th><th className="p-3">Cargo</th><th className="p-3">Situação</th><th className="p-3">Hora</th><th className="p-3">Onde</th><th className="p-3"><span className="sr-only">Portaria</span></th></tr>
              </thead>
              <tbody>
                {!shown.length && <tr><td colSpan={6} className="p-4 text-center text-muted-foreground">Ninguém encontrado com esse filtro.</td></tr>}
                {shown.map((r) => {
                  const status = r.status as BoardStatus;
                  const late = arrivedLateBy(r);
                  return (
                    <tr key={r.booking_id} className="border-b last:border-0">
                      <td className="p-3 font-bold">{r.professional_name}</td>
                      <td className="p-3">{r.role_label ?? "—"}</td>
                      <td className="p-3"><span className={cn("inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold", TONE[status])}>{BOARD_STATUS_LABEL[status] ?? r.status}</span>{late !== null && <span className={cn("ml-1 inline-flex rounded-full px-2.5 py-0.5 text-xs font-bold", TONE.atrasado)}>{late} min atrasado</span>}</td>
                      <td className="p-3 whitespace-nowrap">
                        {r.checked_in_at ? <>Entrou {fmtTime(r.checked_in_at)}{r.checked_out_at && <> · saiu {fmtTime(r.checked_out_at)}{r.out_method === "automatica" && <span className="text-muted-foreground"> (automática)</span>}</>}</> : <span className="text-muted-foreground">Previsto {fmtTime(r.starts_at)}</span>}
                      </td>
                      <td className="p-3 whitespace-nowrap">{whereLabel(r)}</td>
                      <td className="p-3 text-right whitespace-nowrap">
                        {!r.checked_out_at && <Button size="sm" variant="outline" onClick={() => setGate(r)}><DoorOpen /> {r.checked_in_at ? "Saída pela portaria" : "Marcar pela portaria"}</Button>}
                        {r.checked_in_at && !r.checked_out_at && <Button size="sm" variant={leaves.data?.has(r.booking_id) ? "destructive" : "ghost"} className={leaves.data?.has(r.booking_id) ? "" : "text-destructive"} onClick={() => setEarly(r)}>{leaves.data?.has(r.booking_id) ? `Pediu para sair${leaves.data.get(r.booking_id) ? `: ${leaves.data.get(r.booking_id)}` : ""}` : "Saída antes do fim"}</Button>}
                        <Button size="sm" variant="ghost" className="ml-1" onClick={() => setReport(r)} aria-label={`Ocorrência ou elogio: ${r.professional_name}`}><ShieldAlert /> Ocorrência</Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
      {gate && <GateDialog row={gate} jobId={id} onClose={() => setGate(null)} />}
      {early && <ExitDialog bookingId={early.booking_id} name={early.professional_name ?? "Profissional"} jobId={id} onClose={() => setEarly(null)} />}
      {report && <IncidentDialog bookingId={report.booking_id} about={report.professional_name ?? "a pessoa"} onClose={() => setReport(null)} />}
    </div>
  );
}

/** Entry or exit registered by the company for someone whose phone cannot do it. */
function GateDialog({ row, jobId, onClose }: { row: Row; jobId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const leaving = !!row.checked_in_at;
  const [doc, setDoc] = useState<GateDocument | null>(null);
  const [checked, setChecked] = useState(false);
  const [reason, setReason] = useState<string>("");
  const [other, setOther] = useState("");
  const [busy, setBusy] = useState(false);
  const finalReason = reason === "Outro" ? other.trim() : reason;
  const ready = !!finalReason && (leaving || (!!doc && checked));

  async function save() {
    if (!ready) return;
    setBusy(true);
    const { error } = leaving
      ? await supabase.rpc("manual_check_out", { _booking: row.booking_id, _reason: finalReason })
      : await supabase.rpc("manual_check_in", { _booking: row.booking_id, _document_type: doc ?? "", _reason: finalReason });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(leaving ? "Saída registrada pela portaria" : "Entrada registrada pela portaria");
    await qc.invalidateQueries({ queryKey: ["job-checkin-board", jobId] });
    onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{leaving ? "Saída pela portaria" : "Marcar pela portaria"}</DialogTitle>
          <DialogDescription>{row.professional_name}{row.role_label ? ` · ${row.role_label}` : ""}. Use quando o celular da pessoa não consegue fazer o check-in.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {!leaving && (
            <>
              <div role="group" aria-label="Documento conferido" className="space-y-2">
                <p className="text-sm font-semibold">Documento conferido</p>
                <div className="flex gap-2">
                  {GATE_DOCUMENTS.map((d) => <button key={d} type="button" aria-pressed={doc === d} onClick={() => setDoc(d)} className={chip(doc === d)}>{d}</button>)}
                </div>
              </div>
              <label className="flex items-center gap-2 text-sm font-semibold">
                <Checkbox checked={checked} onCheckedChange={(v) => setChecked(v === true)} /> Conferi a foto e o nome
              </label>
            </>
          )}
          <div role="group" aria-label="Motivo" className="space-y-2">
            <p className="text-sm font-semibold">Motivo</p>
            <div className="flex flex-wrap gap-2">
              {GATE_REASONS.map((r) => <button key={r} type="button" aria-pressed={reason === r} onClick={() => setReason(r)} className={chip(reason === r)}>{r}</button>)}
            </div>
            {reason === "Outro" && <Input aria-label="Qual motivo?" value={other} onChange={(e) => setOther(e.target.value)} maxLength={200} placeholder="Qual motivo?" />}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Cancelar</Button>
          <Button variant="cta" disabled={!ready || busy} onClick={() => void save()}>{busy ? "Registrando…" : leaving ? "Registrar saída" : "Registrar entrada"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

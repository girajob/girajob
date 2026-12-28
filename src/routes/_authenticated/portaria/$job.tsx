import { KitDialog, useJobKitBoard } from "@/components/job-kit";
import { phoneLinks } from "@/lib/phone-link";
import { exitPending, flowSteps, nextAction, NEXT_LABEL, type RegisterState } from "@/lib/gate-flow";
import { TeamMessageButton } from "@/components/team-message";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { CloseRegisterDialog, useJobRegister } from "@/components/register-closing";
import type { KitLine } from "@/lib/kit";
import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, Check, KeyRound, LogOut as Exit, Phone, Package, Printer, ScanFace, ScanLine, X, Calculator, MoreVertical, MessageCircle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { ExitDialog } from "@/components/early-exit";
import { useJobTraining } from "@/components/team-training";
import { trainingStatus, type PersonTraining } from "@/lib/training";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/gj";
import { errMsg, fmtTime } from "@/lib/format";
import { useMediaUrl } from "@/lib/media";
import { GATE_STATUS, readGateInput } from "@/lib/team-access";
import { cn } from "@/lib/utils";
import { useCan } from "@/lib/session";
import { readFaces, useCamera } from "@/lib/face";
import { faceProblem } from "@/lib/face-rules";

export const Route = createFileRoute("/_authenticated/portaria/$job")({
  component: Gate,
});

type Row = { booking_id: string; name: string; avatar_url: string | null; role_label: string | null; starts_at: string; status: string; checked_in_at: string | null; checked_out_at: string | null; entry_method: string | null; validated_by_name: string | null; phone: string | null; arrived_at: string | null };
type Found = { booking_id: string; name: string; avatar_url: string | null; role_label: string | null; starts_at: string; confirmed: boolean; verified: boolean; checked_in_at: string | null; method: string; proof: string };
const TONE = { ok: "bg-success-soft text-success", muted: "bg-muted text-muted-foreground", info: "bg-primary-soft text-primary", bad: "bg-destructive-soft text-destructive" } as const;

function Gate() {
  const { job } = Route.useParams();
  const qc = useQueryClient();
  const [tab, setTab] = useState<"todos" | "chegou" | "faltam" | "atrasado" | "dentro" | "caixa" | "saiu">("todos");
  const [search, setSearch] = useState("");
  const [scan, setScan] = useState(false);
  const [faceScan, setFaceScan] = useState(false);
  const [code, setCode] = useState("");
  const [found, setFound] = useState<Found | null>(null);
  const [ok, setOk] = useState<{ name: string; at: string } | null>(null);
  const [manual, setManual] = useState<Row | null>(null);
  const [leaving, setLeaving] = useState<Row | null>(null);
  const [busy, setBusy] = useState(false);

  const events = useQuery({
    queryKey: ["portaria-events"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("portaria_events");
      if (error) throw error;
      return data;
    },
  });
  const board = useQuery({
    queryKey: ["portaria-board", job],
    refetchInterval: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("portaria_board", { _job: job });
      if (error) throw error;
      return data as Row[];
    },
  });
  const training = useJobTraining(job);
  const kitBoard = useJobKitBoard(job);
  // Several-day event: which day the gate is working now (the list below is that day's).
  const jobDays = useQuery({
    queryKey: ["job-days", job],
    queryFn: async () => (await supabase.from("job_days").select("day_no, starts_at, ends_at").eq("job_id", job).order("day_no")).data ?? [],
  });
  const dayNow = (() => {
    const d = jobDays.data ?? [];
    if (d.length < 2) return null;
    const cur = d.find((x) => new Date(x.ends_at).getTime() + 3_600_000 > Date.now()) ?? d[d.length - 1]!;
    return { n: cur.day_no, total: d.length, label: new Date(cur.starts_at).toLocaleDateString("pt-BR", { weekday: "short", day: "2-digit", month: "2-digit" }) };
  })();
  const [kitFor, setKitFor] = useState<Row | null>(null);
  const register = useJobRegister(job);
  const [cashFor, setCashFor] = useState<Row | null>(null);
  const [exitFor, setExitFor] = useState<{ row: Row; pending: ("caixa" | "kit")[]; how: { method?: string; reason?: string } } | null>(null);
  const [exitAsk, setExitAsk] = useState<Row | null>(null);
  /** null = this person does not close a register here (or this user cannot); "none" = not closed today yet. */
  const registerStatus = (booking: string): RegisterState => {
    const reg = register.data;
    const person = reg?.can_close ? reg.people.find((p) => p.booking_id === booking) : undefined;
    if (!reg || !person) return null;
    return (reg.closings.find((c) => c.booking_id === booking && c.day_no === person.day_no)?.status ?? "none") as RegisterState;
  };
  const leaveRequests = useQuery({
    queryKey: ["job-leave-requests", job],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("job_leave_requests", { _job: job });
      if (error) throw error;
      return new Map((data ?? []).map((x) => [x.booking_id, x.note]));
    },
    refetchInterval: 20_000,
  });
  const ev = events.data?.find((e) => e.job_id === job);
  const coverage = useQuery({
    queryKey: ["portaria-face", job],
    enabled: !!ev?.methods?.includes("rosto"),
    queryFn: async () => {
      const { data, error } = await supabase.rpc("portaria_face_coverage", { _job: job });
      if (error) throw error;
      return data?.[0] ?? null;
    },
  });
  const methods = ev?.methods ?? [];
  const canGate = ev?.can_gate ?? false;
  const canExit = useCan("saida");
  const refresh = () => { void qc.invalidateQueries({ queryKey: ["portaria-board", job] }); void qc.invalidateQueries({ queryKey: ["portaria-events"] }); };

  // The green screen goes away by itself so the next person can come.
  useEffect(() => {
    if (!ok) return;
    const t = setTimeout(() => setOk(null), 3000);
    return () => clearTimeout(t);
  }, [ok]);

  async function identify(raw: string) {
    const input = readGateInput(raw);
    if (!input.qr && !input.code) return;
    setBusy(true);
    const { data, error } = await supabase.rpc("portaria_identify", { _job: job, ...(input.qr ? { _qr: input.qr } : { _code: input.code ?? "" }) });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    const r = data?.[0];
    if (!r) { toast.error("Ninguém encontrado"); return; }
    setCode("");
    setFound({ ...r, proof: (input.qr ?? input.code)! });
  }
  async function confirmEntry() {
    if (!found) return;
    setBusy(true);
    const { data, error } = await supabase.rpc("portaria_check_in", { _booking: found.booking_id, _method: found.method, _proof: found.proof });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    setOk({ name: found.name, at: String(data) });
    setFound(null);
    refresh();
  }
  async function refuse() {
    if (!found) return;
    const { error } = await supabase.rpc("portaria_flag", { _booking: found.booking_id, _note: "Rosto não confere com a foto do cadastro" });
    if (error) { toast.error(errMsg(error)); return; }
    toast.warning("Entrada não liberada. O dono da empresa foi avisado.");
    setFound(null);
  }
  /** Exit after the person was identified (QR, code or face), or without reading with a written reason. */
  async function checkOut(r: Row, how: { method?: string; reason?: string }) {
    const { error } = how.method
      ? await supabase.rpc("portaria_check_out", { _booking: r.booking_id, _method: how.method })
      : await supabase.rpc("manual_check_out", { _booking: r.booking_id, _reason: `Saída sem leitura: ${how.reason ?? ""}` });
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(`Saída de ${r.name.split(" ")[0]} registrada`);
    refresh();
  }
  /** Before letting someone go: close the register / take the kit back first. */
  function startExit(r: Row, how: { method?: string; reason?: string }) {
    const pend = exitPending(kitBoard.data?.get(r.booking_id), registerStatus(r.booking_id));
    if (pend.length) setExitFor({ row: r, pending: pend, how }); else void checkOut(r, how);
  }
  function exitFound() {
    if (!found) return;
    const r = (board.data ?? []).find((x) => x.booking_id === found.booking_id);
    setFound(null);
    if (r) startExit(r, { method: found.method });
  }

  if (board.isLoading || events.isLoading) return <Spinner />;
  if (board.isError) return <p role="alert" className="text-sm text-destructive">Você não tem acesso a este evento.</p>;
  const rows = board.data ?? [];
  const inside = rows.filter((r) => r.status === "dentro").length;
  const missing = rows.filter((r) => r.status === "falta" || r.status === "atrasado").length;
  const late = rows.filter((r) => r.status === "atrasado").length;
  const atDoor = rows.filter((r) => r.status === "chegou").length;
  const left = rows.filter((r) => r.checked_out_at).length;
  const cashLeft = rows.filter((r) => r.checked_in_at && ["none", "contestado"].includes(registerStatus(r.booking_id) ?? "")).length;
  const q = search.trim().toLowerCase();
  const list = rows.filter((r) =>
    (tab === "todos" || (tab === "faltam" && (r.status === "falta" || r.status === "atrasado")) || r.status === tab
      || (tab === "caixa" && !!r.checked_in_at && ["none", "contestado"].includes(registerStatus(r.booking_id) ?? ""))) &&
    (!q || r.name.toLowerCase().includes(q)));

  if (ok) {
    return (
      <div role="status" className="fixed inset-0 z-40 flex flex-col items-center justify-center gap-4 bg-success p-6 text-center text-white dark:bg-[#15803d]">
        <span className="grid size-28 place-items-center rounded-full bg-white text-success dark:text-[#15803d]"><Check className="size-16" strokeWidth={3} /></span>
        <p className="font-display text-5xl font-extrabold">ACESSO OK</p>
        <p className="text-2xl font-bold">{ok.name}</p>
        <p className="text-lg opacity-90">Entrada às {fmtTime(ok.at)}</p>
        <Button size="lg" className="mt-6 h-14 w-full max-w-sm bg-white text-lg font-bold text-success dark:text-[#15803d] hover:bg-white/90" onClick={() => setOk(null)}>Próxima pessoa</Button>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-2">
        <Link to="/portaria" aria-label="Voltar" className="grid size-10 shrink-0 place-items-center rounded-xl hover:bg-muted"><ArrowLeft className="size-5" /></Link>
        <div className="min-w-0">
          <div className="text-xs font-semibold text-muted-foreground">{ev?.company}</div>
          <h1 className="truncate font-display text-2xl font-extrabold">{ev?.title ?? "Evento"}</h1>
          {dayNow && <div className="mt-0.5 inline-flex rounded-md bg-primary-soft px-2 py-0.5 text-xs font-bold text-primary">Dia {dayNow.n} de {dayNow.total} · {dayNow.label}</div>}
        </div>
      </div>
      {canGate && rows.length > 0 && <TeamMessageButton jobId={job} className="w-full" />}
      <div className="grid grid-cols-3 gap-2">
        <Count n={inside} label={`entraram de ${rows.length}`} tone="text-success" />
        <Count n={missing} label="ainda faltam" tone="text-foreground" />
        <Count n={late} label="atrasados" tone="text-destructive" />
      </div>

      {(canGate || canExit) && (
        <section className="space-y-2 rounded-2xl border bg-card p-3 shadow-card">
          {!canGate && <p className="text-sm font-semibold">Para registrar a saída, identifique a pessoa:</p>}
          {methods.includes("rosto") && (
            <div>
              <Button size="lg" className="h-14 w-full text-base" onClick={() => setFaceScan(true)}><ScanFace /> Reconhecer rosto</Button>
              {coverage.data && <p className="mt-1 text-center text-xs text-muted-foreground">{coverage.data.with_face} de {coverage.data.total} da equipe com rosto cadastrado. Quem não tem entra pelo QR, código ou entrada manual.</p>}
            </div>
          )}
          {methods.includes("qr") && (
            <Button size="lg" variant={methods.includes("rosto") ? "outline" : "default"} className="h-14 w-full text-base" onClick={() => setScan(true)}><ScanLine /> Ler QR do trabalhador</Button>
          )}
          {methods.includes("codigo") && (
            <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); void identify(code); }}>
              <Input inputMode="numeric" autoComplete="off" aria-label="Código de entrada" placeholder="Código de 6 números" maxLength={7} value={code} onChange={(e) => setCode(e.target.value)} className="h-12 text-lg tracking-widest" />
              <Button type="submit" variant="outline" className="h-12" disabled={busy || code.replace(/\D/g, "").length !== 6}><KeyRound /> Buscar</Button>
            </form>
          )}
          {!methods.includes("qr") && !methods.includes("codigo") && !methods.includes("rosto") && <p className="text-sm text-muted-foreground">Neste evento a entrada é só pela lista: use "Entrada manual" em cada pessoa.</p>}
        </section>
      )}

      <div className="space-y-2">
        <Input type="search" aria-label="Buscar por nome" placeholder="Buscar por nome" value={search} onChange={(e) => setSearch(e.target.value)} className="h-11" />
        <div role="group" aria-label="Filtro" className="flex flex-wrap gap-1.5">
          {([["todos", `Todos ${rows.length}`], ...(atDoor ? [["chegou", `Na porta ${atDoor}`] as const] : []), ["faltam", `Faltam ${missing}`], ["atrasado", `Atrasados ${late}`], ["dentro", `Dentro ${inside}`], ...(cashLeft ? [["caixa", `Falta caixa ${cashLeft}`] as const] : []), ...(left ? [["saiu", `Saíram ${left}`] as const] : [])] as const).map(([k, l]) => (
            <button key={k} type="button" aria-pressed={tab === k} onClick={() => setTab(k)}
              className={cn("min-h-9 rounded-full border px-3 text-sm font-semibold", tab === k ? "border-foreground bg-foreground text-background" : "bg-card")}>{l}</button>
          ))}
        </div>
      </div>

      <ul className="divide-y rounded-2xl border bg-card">
        {list.map((r) => <PersonRow key={r.booking_id} r={r} canGate={canGate} canExit={canExit} onManual={() => setManual(r)} onOut={() => setExitAsk(r)} onEarly={() => setLeaving(r)} training={training.data?.find((t) => t.booking_id === r.booking_id)} kit={kitBoard.data?.get(r.booking_id)} onKit={() => setKitFor(r)} register={registerStatus(r.booking_id)} onCash={() => setCashFor(r)} leaveNote={leaveRequests.data?.has(r.booking_id) ? leaveRequests.data.get(r.booking_id) ?? "" : null} />)}
        {!list.length && <li className="p-4 text-sm text-muted-foreground">Ninguém neste filtro.</li>}
      </ul>

      <Button asChild variant="outline" className="h-12 w-full"><Link to="/portaria/$job/lista" params={{ job }}><Printer /> Imprimir lista de presença</Link></Button>

      {faceScan && <FaceScanner job={job} onClose={() => setFaceScan(false)} onFound={(f) => { setFaceScan(false); setFound(f); }} />}
      {scan && <Scanner onClose={() => setScan(false)} onRead={(v) => { setScan(false); void identify(v); }} />}
      {found && <ConfirmPerson found={found} busy={busy} canEntry={canGate} canExit={canExit} onYes={() => void confirmEntry()} onExit={exitFound} onNo={() => void refuse()} onClose={() => setFound(null)} />}
      {exitAsk && <ExitHow row={exitAsk} methods={methods} onClose={() => setExitAsk(null)}
        onScan={() => { setExitAsk(null); setScan(true); }} onFace={() => { setExitAsk(null); setFaceScan(true); }}
        onNoRead={(reason) => { const r = exitAsk; setExitAsk(null); startExit(r, { reason }); }} />}
      {cashFor && register.data && (() => {
        const person = register.data.people.find((p) => p.booking_id === cashFor.booking_id);
        const change = (kitBoard.data?.get(cashFor.booking_id) ?? []).filter((l) => l.kind === "valor").reduce((s, l) => s + Number(l.amount ?? 0), 0);
        return person ? <CloseRegisterDialog jobId={job} person={person} reg={register.data} change={change} onClose={() => setCashFor(null)} /> : null;
      })()}
      {exitFor && <ExitChecklist name={exitFor.row.name} pending={exitFor.pending} onClose={() => setExitFor(null)}
        onCash={() => { setCashFor(exitFor.row); setExitFor(null); }} onKit={() => { setKitFor(exitFor.row); setExitFor(null); }}
        onExit={() => { void checkOut(exitFor.row, exitFor.how); setExitFor(null); }} />}
      {kitFor && <KitDialog jobId={job} person={kitFor} lines={kitBoard.data?.get(kitFor.booking_id) ?? []} onClose={() => setKitFor(null)} />}
      {leaving && <ExitDialog bookingId={leaving.booking_id} name={leaving.name} jobId={job} onClose={() => { setLeaving(null); refresh(); void qc.invalidateQueries({ queryKey: ["job-leave-requests", job] }); }} />}
      {manual && <ManualEntry row={manual} onClose={() => setManual(null)} onDone={() => { setOk({ name: manual.name, at: new Date().toISOString() }); setManual(null); refresh(); }} />}
    </div>
  );
}

function Count({ n, label, tone }: { n: number; label: string; tone: string }) {
  return (
    <div className="rounded-2xl bg-sidebar p-3 text-sidebar-foreground">
      <div className={cn("font-display text-3xl font-extrabold", tone === "text-foreground" ? "text-white" : tone === "text-success" ? "text-[#2fd07a]" : "text-[#ff8a96]")}>{n}</div>
      <div className="text-xs opacity-80">{label}</div>
    </div>
  );
}

function PersonRow({ r, canGate, canExit, onManual, onOut, onEarly, leaveNote, training, kit, onKit, register, onCash }: { r: Row; canGate: boolean; canExit: boolean; onManual: () => void; onOut: () => void; onEarly: () => void; leaveNote: string | null; training?: (PersonTraining & { first_time: boolean }) | undefined; kit?: KitLine[] | undefined; onKit: () => void; register: RegisterState; onCash: () => void }) {
  const photo = useMediaUrl(r.avatar_url);
  const st = GATE_STATUS[r.status] ?? GATE_STATUS["falta"]!;
  const steps = flowSteps(r, kit, register);
  const next = nextAction(r, kit);
  const main = next === "entrada" ? onManual : next === "saida" ? onOut : next ? onKit : null;
  const inside = !!r.checked_in_at && !r.checked_out_at;
  return (
    <li className={cn("flex items-center gap-3 p-3", leaveNote !== null && inside && "bg-destructive/5")}>
      {photo ? <img src={photo} alt="" className="size-11 shrink-0 rounded-full object-cover" />
        : <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center rounded-full bg-primary-soft font-bold text-primary">{r.name.trim()[0]?.toUpperCase()}</span>}
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate font-semibold">{r.name}</span>
          <span className={cn("shrink-0 rounded-md px-1.5 py-0.5 text-[11px] font-bold", TONE[st.tone])}>{st.label}</span>
        </div>
        <div className="truncate text-xs text-muted-foreground">
          {r.role_label ?? "Equipe"}{!r.checked_in_at && !r.arrived_at ? ` · chegar até ${fmtTime(r.starts_at)}` : ""}
          {r.checked_in_at && r.validated_by_name ? ` · por ${r.validated_by_name.split(" ")[0]}` : ""}
        </div>
        {phoneLinks(r.phone) && (
          <a href={phoneLinks(r.phone)!.tel} className="mt-0.5 inline-flex items-center gap-1 text-xs font-semibold tabular-nums text-primary">
            <Phone className="size-3.5" /> {phoneLinks(r.phone)!.text}
          </a>
        )}
        <ol aria-label="Etapas" className="mt-1 flex flex-wrap items-center gap-x-1 gap-y-0.5 text-[11px] font-semibold">
          {steps.map((x, i) => (
            <li key={x.key} className="flex items-center gap-1">
              {i > 0 && <span aria-hidden="true" className="text-muted-foreground/60">›</span>}
              <span className={cn(x.state === "feito" ? "text-success" : x.state === "alerta" ? "text-destructive" : "text-muted-foreground")}>
                {x.state === "feito" ? "✓ " : x.state === "alerta" ? "! " : ""}{x.label}{x.at && (x.key === "chegou" || x.key === "entrou" || x.key === "saida") ? ` ${fmtTime(x.at)}` : ""}
              </span>
            </li>
          ))}
        </ol>
        {training && !r.checked_in_at && (training.open_questions > 0 || training.opened === 0) && (
          <div className="mt-1 text-xs font-bold text-cta-ink">Treinamento: {trainingStatus(training).text}{training.first_time ? " · 1ª vez com vocês" : ""}</div>
        )}
        {leaveNote !== null && inside && <div className="mt-1 text-xs font-bold text-destructive">Pediu para sair antes{leaveNote ? `: ${leaveNote}` : ""}</div>}
      </div>
      {(next === "saida" ? canExit : canGate) && next && main && (
        <Button size="sm" variant={next === "saida" ? "outline" : "default"} className="shrink-0" onClick={main} aria-label={`${NEXT_LABEL[next]}: ${r.name}`}>
          {next === "saida" ? <Exit /> : next === "entrada" ? null : <Package />} {NEXT_LABEL[next]}
        </Button>
      )}
      {(canGate || canExit || r.phone) && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button size="icon" variant="ghost" className="shrink-0" aria-label={`Mais ações para ${r.name}`}><MoreVertical /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {phoneLinks(r.phone) && <DropdownMenuItem asChild><a href={phoneLinks(r.phone)!.tel}><Phone /> Ligar</a></DropdownMenuItem>}
            {phoneLinks(r.phone) && <DropdownMenuItem asChild><a href={phoneLinks(r.phone)!.whatsapp} target="_blank" rel="noreferrer"><MessageCircle /> WhatsApp</a></DropdownMenuItem>}
            {canGate && !r.checked_in_at && next !== "entrada" && <DropdownMenuItem onSelect={onManual}>Entrada manual</DropdownMenuItem>}
            {(canGate || canExit) && kit?.length && (r.checked_in_at || r.arrived_at) ? <DropdownMenuItem onSelect={onKit}><Package /> Kit</DropdownMenuItem> : null}
            {(canGate || canExit) && register && r.checked_in_at ? <DropdownMenuItem onSelect={onCash}><Calculator /> {register === "none" ? "Fechar caixa" : "Ver caixa"}</DropdownMenuItem> : null}
            {canExit && inside && <DropdownMenuItem onSelect={onEarly} className="text-destructive">Saída antes do fim</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </li>
  );
}

/** "Saída" on a row: identify the person (QR, face or code at the top) or, as an exception, without reading with a reason. */
function ExitHow({ row, methods, onClose, onScan, onFace, onNoRead }: { row: Row; methods: string[]; onClose: () => void; onScan: () => void; onFace: () => void; onNoRead: (reason: string) => void }) {
  const [noRead, setNoRead] = useState(false);
  const [reason, setReason] = useState("");
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Saída de {row.name.split(" ")[0]}</DialogTitle>
          <DialogDescription>A saída é registrada identificando a pessoa, como na entrada.</DialogDescription>
        </DialogHeader>
        {!noRead ? (
          <div className="space-y-2">
            {methods.includes("qr") && <Button className="h-12 w-full" onClick={onScan}><ScanLine /> Ler o QR da pessoa</Button>}
            {methods.includes("rosto") && <Button className="h-12 w-full" variant="outline" onClick={onFace}><ScanFace /> Reconhecer o rosto</Button>}
            {methods.includes("codigo") && <p className="text-center text-xs text-muted-foreground">Ou digite o código de 6 números da pessoa no topo da tela.</p>}
            <button type="button" className="w-full pt-2 text-center text-sm font-semibold text-muted-foreground underline" onClick={() => setNoRead(true)}>Não dá para ler (celular descarregado, sem internet…)</button>
          </div>
        ) : (
          <div className="space-y-2">
            <label className="block space-y-1 text-sm font-semibold">Por que a saída vai sem leitura?
              <Input autoFocus value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} placeholder="Ex.: celular descarregado, conferi o documento" />
            </label>
            <p className="text-xs text-muted-foreground">Fica registrado como “Saída sem leitura” com o seu nome e o motivo.</p>
            <DialogFooter>
              <Button variant="ghost" onClick={() => setNoRead(false)}>Voltar</Button>
              <Button disabled={reason.trim().length < 5} onClick={() => onNoRead(reason.trim())}><Exit /> Registrar saída sem leitura</Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** "Saída" with something still open: close the register and/or take the kit back first. */
function ExitChecklist({ name, pending, onCash, onKit, onExit, onClose }: { name: string; pending: ("caixa" | "kit")[]; onCash: () => void; onKit: () => void; onExit: () => void; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Antes de liberar {name.split(" ")[0]}</DialogTitle>
          <DialogDescription>Ainda falta:</DialogDescription>
        </DialogHeader>
        <div className="space-y-2">
          {pending.includes("caixa") && <Button className="h-12 w-full justify-start" onClick={onCash}><Calculator /> Fechar o caixa</Button>}
          {pending.includes("kit") && <Button className="h-12 w-full justify-start" variant={pending.includes("caixa") ? "outline" : "default"} onClick={onKit}><Package /> Receber o kit de volta</Button>}
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onExit}>Registrar saída mesmo assim</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Camera reader. Phone: back camera; notebook: the webcam (or any camera picked). Says why when the camera cannot open. */
function Scanner({ onRead, onClose }: { onRead: (v: string) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const read = useRef(onRead);
  read.current = onRead;
  const scanner = useRef<{ setCamera(id: string): Promise<void> } | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [cams, setCams] = useState<{ id: string; label: string }[]>([]);
  const [cam, setCam] = useState("");
  const [typed, setTyped] = useState("");
  useEffect(() => {
    let stop = () => {};
    let done = false;
    void (async () => {
      try {
        const { default: QrScanner } = await import("qr-scanner");
        if (!video.current) return;
        if (!(await QrScanner.hasCamera())) { setErr(cameraError({ name: "NotFoundError" })); return; }
        const s = new QrScanner(video.current, (res) => {
          if (done) return;
          done = true;
          s.stop();
          read.current(res.data);
        }, { preferredCamera: "environment", highlightScanRegion: true, returnDetailedScanResult: true, maxScansPerSecond: 10 });
        stop = () => { s.stop(); s.destroy(); };
        scanner.current = s;
        await s.start();
        // Labels only show after permission: list the cameras now (a notebook may have more than one).
        const list = await QrScanner.listCameras(true).catch(() => []);
        setCams(list.map((c, i) => ({ id: c.id, label: c.label || `Câmera ${i + 1}` })));
      } catch (e) {
        setErr(cameraError(e));
      }
    })();
    return () => stop();
  }, []);
  async function pick(id: string) {
    setCam(id);
    try { await scanner.current?.setCamera(id); } catch (e) { setErr(cameraError(e)); }
  }
  const code = typed.replace(/\D/g, "");
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md p-3">
        <DialogHeader><DialogTitle>Aponte para o QR do trabalhador</DialogTitle></DialogHeader>
        {err ? <p role="alert" className="text-sm text-destructive">{err}</p> : <video ref={video} className="aspect-square w-full rounded-xl bg-black object-cover" muted playsInline />}
        {!err && <p className="text-xs text-muted-foreground">No notebook, segure o celular com o QR a uns 20 cm da câmera, com o brilho da tela no máximo.</p>}
        {cams.length > 1 && (
          <select aria-label="Câmera" className="h-10 w-full rounded-lg border bg-card px-3 text-sm" value={cam} onChange={(e) => void pick(e.target.value)}>
            <option value="">Trocar de câmera…</option>
            {cams.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
        )}
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (code.length === 6) read.current(code); }}>
          <Input value={typed} onChange={(e) => setTyped(e.target.value)} placeholder="Ou digite o código de 6 números" inputMode="numeric" maxLength={7} aria-label="Código de 6 números" />
          <Button type="submit" disabled={code.length !== 6}>Usar</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Why the camera did not open, in words the gate person can act on. */
function cameraError(e: unknown): string {
  const name = (e as { name?: string } | null)?.name ?? (typeof e === "string" ? e : "");
  if (/NotAllowed|Permission|denied/i.test(name)) return "A câmera foi bloqueada. Clique no cadeado ao lado do endereço do site, permita a Câmera e abra o leitor de novo. Ou digite o código de 6 números abaixo.";
  if (/NotFound|no camera|Camera not found/i.test(name)) return "Nenhuma câmera encontrada neste aparelho. Digite o código de 6 números abaixo.";
  if (/NotReadable|TrackStart|Could not start/i.test(name)) return "A câmera está sendo usada por outro programa (Meet, Zoom, Teams). Feche-o e abra o leitor de novo, ou digite o código abaixo.";
  if (/Overconstrained/i.test(name)) return "Esta câmera não aceitou o modo de leitura. Abra o leitor de novo ou digite o código de 6 números abaixo.";
  if (/Secure|insecure/i.test(name)) return "A câmera só abre com o site em https. Abra pelo girajob.com.br.";
  return "Não foi possível abrir a câmera. Permita o uso da câmera ou digite o código de 6 números abaixo.";
}

/** Back camera reads faces; the server compares only with the team of this event. */
function FaceScanner({ job, onFound, onClose }: { job: string; onFound: (f: Found) => void; onClose: () => void }) {
  const { video, state } = useCamera("environment");
  const [hint, setHint] = useState("Preparando o leitor…");
  const [misses, setMisses] = useState(0);
  const found = useRef(onFound);
  found.current = onFound;
  useEffect(() => {
    if (state !== "pronta") return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    let wait = 400;
    const tick = async () => {
      if (stop || !video.current) return;
      wait = 400;
      try {
        const faces = await readFaces(video.current);
        if (stop) return;
        const problem = faceProblem(faces, { minShare: 0.12 });
        if (problem) setHint(problem);
        else {
          setHint("Conferindo…");
          const { data, error } = await supabase.rpc("portaria_face_match", { _job: job, _descriptor: faces[0]!.descriptor });
          if (stop) return;
          if (error) { setHint(errMsg(error)); wait = 2500; }
          else if (data?.[0]) {
            const r = data[0];
            stop = true;
            found.current({ booking_id: r.booking_id, name: r.name, avatar_url: r.avatar_url, role_label: r.role_label, starts_at: r.starts_at,
              confirmed: r.confirmed, verified: r.verified, checked_in_at: r.checked_in_at, method: "rosto", proof: r.match_id });
            return;
          } else {
            setMisses((m) => m + 1);
            setHint("Não reconheci ninguém da equipe deste evento");
            wait = 1500;
          }
        }
      } catch {
        setHint("Não foi possível carregar o leitor. Confira a internet.");
        return;
      }
      timer = setTimeout(() => void tick(), wait);
    };
    void tick();
    return () => { stop = true; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, job]);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md p-3">
        <DialogHeader><DialogTitle>Aponte para o rosto da pessoa</DialogTitle></DialogHeader>
        {state === "erro" ? <p role="alert" className="text-sm text-destructive">Não foi possível abrir a câmera. Permita o uso da câmera ou use o QR ou o código.</p> : (
          <div className="relative aspect-[3/4] w-full overflow-hidden rounded-xl bg-black">
            <video ref={video} className="size-full object-cover" muted playsInline />
            <div aria-hidden="true" className="pointer-events-none absolute inset-[15%] rounded-[50%] border-4 border-white/80" />
          </div>
        )}
        <p role="status" className="text-center font-semibold">{state === "abrindo" ? "Abrindo a câmera…" : hint}</p>
        {misses >= 3 && <p className="text-center text-sm text-muted-foreground">Se a pessoa não cadastrou o rosto, use o QR, o código ou a entrada manual com documento.</p>}
      </DialogContent>
    </Dialog>
  );
}

function ConfirmPerson({ found, busy, canEntry, canExit, onYes, onExit, onNo, onClose }: { found: Found; busy: boolean; canEntry: boolean; canExit: boolean; onYes: () => void; onExit: () => void; onNo: () => void; onClose: () => void }) {
  const photo = useMediaUrl(found.avatar_url);
  const exiting = !!found.checked_in_at;
  return (
    <div className="fixed inset-0 z-40 flex flex-col overflow-y-auto bg-sidebar p-5 text-sidebar-foreground">
      <button type="button" onClick={onClose} aria-label="Fechar" className="ml-auto grid size-11 place-items-center rounded-xl hover:bg-sidebar-accent"><X className="size-6" /></button>
      <div className="mx-auto flex w-full max-w-sm flex-1 flex-col gap-4">
        <div className="mx-auto aspect-[4/5] w-56 overflow-hidden rounded-3xl border-4 border-[#2fd07a] bg-sidebar-accent">
          {photo ? <img src={photo} alt={`Foto do cadastro de ${found.name}`} className="size-full object-cover" />
            : <div className="grid size-full place-items-center p-4 text-center text-sm opacity-80">Sem foto no cadastro: peça o documento com foto</div>}
        </div>
        <div className="text-center">
          <p className="font-display text-3xl font-extrabold text-white">{found.name}</p>
          <p className="opacity-80">{found.role_label ?? "Equipe"} · entrada prevista {fmtTime(found.starts_at)}</p>
        </div>
        <ul className="space-y-1.5 rounded-2xl bg-sidebar-accent p-3 text-sm">
          <li className="flex gap-2"><Check className="size-4 text-[#2fd07a]" />{found.method === "qr" ? "QR válido para este evento" : found.method === "rosto" ? "Rosto reconhecido na equipe deste evento" : "Código válido para este evento"}</li>
          <li className="flex gap-2">{found.confirmed ? <Check className="size-4 text-[#2fd07a]" /> : <X className="size-4 text-[#ffb48a]" />}{found.confirmed ? "Confirmou presença" : "Ainda não confirmou presença"}</li>
          <li className="flex gap-2">{found.verified ? <Check className="size-4 text-[#2fd07a]" /> : <X className="size-4 text-[#ffb48a]" />}{found.verified ? "Documento conferido pela GiraJob" : "Documento ainda não conferido: peça o RG ou a CNH"}</li>
          {found.checked_in_at && <li className="flex gap-2 font-bold text-white"><Check className="size-4 text-[#2fd07a]" />Entrou às {fmtTime(found.checked_in_at)}</li>}
        </ul>
        <p className="text-center text-lg font-bold text-white">{exiting ? "Saída: a pessoa na sua frente é a da foto?" : "A pessoa na sua frente é a da foto?"}</p>
        <div className="mt-auto grid gap-2 pb-2">
          {exiting ? (
            canExit
              ? <Button size="lg" disabled={busy} onClick={onExit} className="h-14 bg-[#f07a2e] text-lg font-extrabold text-white hover:bg-[#f07a2e]/90"><Exit /> Sim, confirmar saída</Button>
              : <p className="rounded-xl bg-sidebar-accent p-3 text-center text-sm font-semibold">Já entrou. A saída é registrada por quem tem a permissão “Registrar saída”.</p>
          ) : canEntry
            ? <Button size="lg" disabled={busy} onClick={onYes} className="h-14 bg-[#2fd07a] text-lg font-extrabold text-[#0b3d25] hover:bg-[#2fd07a]/90">Sim, confirmar entrada</Button>
            : <p className="rounded-xl bg-sidebar-accent p-3 text-center text-sm font-semibold">Esta pessoa ainda não entrou. A entrada é feita por quem tem “Check-in e portaria”.</p>}
          <Button size="lg" variant="outline" disabled={busy} onClick={onNo} className="h-12 border-2 border-[#ff8a96] bg-transparent font-bold text-[#ff8a96] hover:bg-[#ff8a96]/10">Não é a pessoa</Button>
          <p className="text-center text-xs opacity-70">"Não é a pessoa" não libera a entrada e avisa o dono da empresa.</p>
        </div>
      </div>
    </div>
  );
}

function ManualEntry({ row, onClose, onDone }: { row: Row; onClose: () => void; onDone: () => void }) {
  const [doc, setDoc] = useState<"RG" | "CNH">("RG");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  async function save() {
    setBusy(true);
    const { error } = await supabase.rpc("manual_check_in", { _booking: row.booking_id, _document_type: doc, _reason: reason });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    onDone();
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>Entrada manual de {row.name.split(" ")[0]}</DialogTitle>
          <DialogDescription>Confira o documento com foto. A entrada fica marcada com o seu nome para o dono da empresa.</DialogDescription>
        </DialogHeader>
        <div role="radiogroup" aria-label="Documento conferido" className="grid grid-cols-2 gap-2">
          {(["RG", "CNH"] as const).map((d) => (
            <button key={d} type="button" role="radio" aria-checked={doc === d} onClick={() => setDoc(d)}
              className={cn("min-h-11 rounded-xl border-2 font-semibold", doc === d ? "border-primary bg-primary-soft text-primary" : "border-border")}>{d}</button>
          ))}
        </div>
        <Input aria-label="Motivo" placeholder="Motivo (ex.: celular sem bateria)" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} />
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button variant="cta" disabled={busy || reason.trim().length < 3} onClick={() => void save()}>Liberar entrada</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

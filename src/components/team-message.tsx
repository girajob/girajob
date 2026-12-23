import { useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { BellRing, Check, MapPin, Megaphone, Search, Send, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PersonPhoto } from "@/components/hired-team";
import { errMsg, fmtDate, fmtTime } from "@/lib/format";
import { PLACES } from "@/lib/recados";
import {
  audience, personState, pickerList, readLine, rpcTarget, sectors, STATUS_LABEL, summary, TARGET_LABEL,
  type Choice, type Mode, type Recipient, type Status,
} from "@/lib/team-message";
import { useCan } from "@/lib/session";
import { cn } from "@/lib/utils";

const TEMPLATES = [
  "O evento vai começar mais cedo. Por favor, estejam na portaria às ",
  "Lembrete: tragam documento com foto e cheguem com 30 minutos de antecedência.",
  "Mudança de local de entrada: usem o portão ",
  "Obrigado pelo trabalho de hoje! O pagamento sai até ",
];
const MODES: { value: Mode; label: string }[] = [
  { value: "todos", label: "Todos" },
  { value: "situacao", label: "Situação" },
  { value: "setor", label: "Setor" },
  { value: "pessoas", label: "Pessoas" },
];
const STATE_TONE = { ok: "bg-primary-soft text-primary", wait: "bg-cta-soft text-cta-ink", off: "bg-muted text-muted-foreground" } as const;
const chip = (on: boolean) => cn("rounded-full border px-3 py-1.5 text-sm font-semibold", on ? "border-primary bg-primary text-primary-foreground" : "bg-card");

/**
 * Company: the one place to message the hired team (send_team_message, 0256):
 * everyone, by situation, by sector, or chosen people (search by name), with priority and "onde ir".
 * Choosing people needs the 'mensagens' permission; area managers only see their area.
 */
export function TeamMessageButton({ jobId, endsAt, className }: { jobId: string; endsAt?: string | undefined; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button variant="outline" className={className} onClick={() => setOpen(true)}><Megaphone /> Mensagem para a equipe</Button>
      {open && <TeamMessageDialog jobId={jobId} endsAt={endsAt} onClose={() => setOpen(false)} />}
    </>
  );
}

function TeamMessageDialog({ jobId, endsAt, onClose }: { jobId: string; endsAt?: string | undefined; onClose: () => void }) {
  const qc = useQueryClient();
  const canPick = useCan("mensagens");
  const ended = !!endsAt && new Date(endsAt).getTime() <= Date.now();
  const statuses: Status[] = ended ? ["trabalhou"] : ["nao_entraram", "no_evento", "trabalhou"];
  const [choice, setChoice] = useState<Choice>({ mode: ended ? "situacao" : "todos", status: ended ? "trabalhou" : "nao_entraram", roles: [], picked: [] });
  const [search, setSearch] = useState("");
  const [urgent, setUrgent] = useState(false);
  const [place, setPlace] = useState<string | null>(null);
  const [other, setOther] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [openMsg, setOpenMsg] = useState<string | null>(null);

  const people = useQuery({
    queryKey: ["team-message-recipients", jobId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("team_message_recipients", { _job: jobId });
      if (error) throw error;
      return (data ?? []) as Recipient[];
    },
  });
  const history = useQuery({
    queryKey: ["job-team-messages", jobId],
    refetchInterval: 15_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("job_team_messages_list", { _job: jobId });
      if (error) throw error;
      return data ?? [];
    },
  });
  const board = useQuery({
    queryKey: ["job-messages", jobId],
    enabled: !!openMsg,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("job_messages_board", { _job: jobId });
      if (error) throw error;
      return data ?? [];
    },
  });

  const rows = people.data ?? [];
  const secs = useMemo(() => sectors(rows), [rows]);
  const list = useMemo(() => pickerList(rows, choice.mode === "pessoas" ? choice.roles : [], search), [rows, choice.mode, choice.roles, search]);
  const count = audience(rows, choice).length;
  const typedPlace = place === "__outro" ? other.trim() : place;
  const set = (p: Partial<Choice>) => setChoice((c) => ({ ...c, ...p }));
  const toggle = (arr: string[], id: string) => (arr.includes(id) ? arr.filter((x) => x !== id) : [...arr, id]);

  async function send() {
    setBusy(true);
    const { data, error } = await supabase.rpc("send_team_message", {
      _job: jobId, _body: text.trim(), ...rpcTarget(choice), _priority: urgent ? "urgente" : "normal", _place: typedPlace ?? "",
    });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(`${urgent ? "Recado urgente enviado" : "Mensagem enviada"} para ${data} ${data === 1 ? "pessoa" : "pessoas"}`);
    setText("");
    set({ picked: [] });
    void qc.invalidateQueries({ queryKey: ["job-team-messages", jobId] });
    void qc.invalidateQueries({ queryKey: ["job-messages", jobId] });
  }

  async function remind(team: string) {
    const { data, error } = await supabase.rpc("remind_unread_messages", { _job: jobId, _team_message: team });
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(data ? `Lembrete enviado para ${data} ${data === 1 ? "pessoa" : "pessoas"}` : "Ninguém para lembrar agora (lembrete no máximo a cada 10 minutos)");
    void qc.invalidateQueries({ queryKey: ["job-messages", jobId] });
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Mensagem para a equipe</DialogTitle>
          <DialogDescription>Chega como aviso no celular de quem foi contratado para este evento.</DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <p className="text-sm font-semibold">Para quem?</p>
          <div className="grid grid-cols-4 gap-1 rounded-xl bg-muted p-1">
            {MODES.filter((m) => !ended || m.value !== "todos").map((m) => (
              <button key={m.value} type="button" aria-pressed={choice.mode === m.value} onClick={() => set({ mode: m.value, roles: [] })}
                className={cn("rounded-lg px-2 py-1.5 text-sm font-semibold", choice.mode === m.value ? "bg-card shadow-sm" : "text-muted-foreground")}>{m.label}</button>
            ))}
          </div>

          {choice.mode === "situacao" && (
            <div className="flex flex-wrap gap-1.5">
              {statuses.map((s) => <button key={s} type="button" aria-pressed={choice.status === s} onClick={() => set({ status: s })} className={chip(choice.status === s)}>{STATUS_LABEL[s]}</button>)}
            </div>
          )}

          {(choice.mode === "setor" || choice.mode === "pessoas") && secs.length > 1 && (
            <div className="flex flex-wrap gap-1.5">
              {choice.mode === "pessoas" && <button type="button" aria-pressed={!choice.roles.length} onClick={() => set({ roles: [] })} className={chip(!choice.roles.length)}>Todos os setores</button>}
              {secs.map((s) => (
                <button key={s.id} type="button" aria-pressed={choice.roles.includes(s.id)} onClick={() => set({ roles: toggle(choice.roles, s.id) })} className={chip(choice.roles.includes(s.id))}>
                  {s.label} <span className="opacity-70">({s.count})</span>
                </button>
              ))}
            </div>
          )}
          {choice.mode === "setor" && secs.length <= 1 && <p className="text-sm text-muted-foreground">Este evento tem uma função só. Use “Todos”.</p>}

          {choice.mode === "pessoas" && (!canPick ? (
            <p className="rounded-xl bg-muted p-3 text-sm">Para escolher pessoas, peça ao dono da empresa para liberar “Enviar mensagens” no seu acesso.</p>
          ) : (
            <div className="space-y-2">
              <div className="relative">
                <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar pelo nome" className="pl-9" />
              </div>
              <ul className="max-h-64 divide-y overflow-y-auto rounded-xl border">
                {list.map((r) => {
                  const on = choice.picked.includes(r.booking_id);
                  const st = personState(r);
                  return (
                    <li key={r.booking_id}>
                      <button type="button" aria-pressed={on} onClick={() => set({ picked: toggle(choice.picked, r.booking_id) })}
                        className={cn("flex w-full items-center gap-3 px-3 py-2 text-left", on && "bg-primary-soft/50")}>
                        <PersonPhoto path={r.avatar_url} name={r.full_name} className="size-9 shrink-0 text-sm" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-bold">{r.full_name ?? "Profissional"}</span>
                          <span className="block truncate text-xs text-muted-foreground">{r.role_label ?? "Profissional"}</span>
                        </span>
                        <span className={cn("rounded-md px-1.5 py-0.5 text-[11px] font-bold", STATE_TONE[st.tone])}>{st.text}</span>
                        <span className={cn("grid size-6 shrink-0 place-items-center rounded-md border-2", on ? "border-primary bg-primary text-primary-foreground" : "border-border")}>{on && <Check className="size-4" />}</span>
                      </button>
                    </li>
                  );
                })}
                {!list.length && <li className="p-3 text-center text-sm text-muted-foreground">{people.isLoading ? "Carregando…" : "Ninguém com esse nome."}</li>}
              </ul>
              {choice.picked.length > 0 && <button type="button" className="text-xs font-semibold text-primary" onClick={() => set({ picked: [] })}>Limpar escolha ({choice.picked.length})</button>}
            </div>
          ))}
        </div>

        <div className="space-y-1.5">
          <p className="text-sm font-semibold">Prioridade</p>
          <div className="grid grid-cols-2 gap-2">
            {[false, true].map((u) => (
              <button key={String(u)} type="button" aria-pressed={urgent === u} onClick={() => setUrgent(u)}
                className={cn("rounded-xl border-2 px-3 py-2 text-sm font-bold", urgent === u ? (u ? "border-destructive bg-destructive/10 text-destructive" : "border-primary bg-primary-soft/50") : "border-border")}>
                {u ? "Urgente" : "Normal"}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-1.5">
          <p className="flex items-center gap-1 text-sm font-semibold"><MapPin className="size-4" /> Onde ir <span className="font-normal text-muted-foreground">(opcional)</span></p>
          <div className="flex flex-wrap gap-1.5">
            {[null, ...PLACES, "__outro"].map((p) => (
              <button key={p ?? "nenhum"} type="button" aria-pressed={place === p} onClick={() => setPlace(p)} className={chip(place === p)}>
                {p === null ? "Nenhum" : p === "__outro" ? "Outro…" : p}
              </button>
            ))}
          </div>
          {place === "__outro" && <Input autoFocus maxLength={60} value={other} onChange={(e) => setOther(e.target.value)} placeholder="Ex.: Portão B, atrás do palco" />}
        </div>

        <div className="flex flex-wrap gap-1.5">
          {TEMPLATES.map((t) => <button key={t} type="button" onClick={() => setText(t)} className="rounded-full bg-muted px-2.5 py-1 text-left text-xs">{t.length > 48 ? `${t.slice(0, 46)}…` : t}</button>)}
        </div>
        <Textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={500} rows={4}
          placeholder={urgent ? "Ex.: Precisamos de reforço no caixa 2 agora." : "Ex.: O evento vai começar mais cedo. Estejam na portaria às 17h."} />
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className={cn("font-semibold", count ? "text-foreground" : "text-destructive")}>{people.isLoading ? "" : summary(rows, choice)}</span>
          <span className="text-muted-foreground">{text.length}/500</span>
        </div>
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><ShieldCheck className="size-4 text-success" /> O telefone fica protegido. A mensagem chega com o seu nome e o da empresa.</p>

        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={onClose}>Fechar</Button>
          <Button variant={urgent ? "destructive" : "cta"} disabled={busy || text.trim().length < 2 || !count || (place === "__outro" && !other.trim()) || (choice.mode === "pessoas" && !canPick)} onClick={() => void send()}>
            <Send /> {urgent ? "Enviar urgente" : "Enviar"}
          </Button>
        </DialogFooter>

        {!!history.data?.length && (
          <div className="space-y-2 border-t pt-3">
            <p className="text-sm font-bold">Enviadas</p>
            <ul className="space-y-2 text-sm">
              {history.data.map((m) => {
                const expanded = openMsg === m.id;
                const who = (board.data ?? []).filter((r) => r.team_message_id === m.id);
                return (
                  <li key={m.id} className={cn("rounded-xl bg-muted p-2", m.priority === "urgente" && "ring-1 ring-destructive/50")}>
                    <button type="button" className="w-full text-left" onClick={() => setOpenMsg(expanded ? null : m.id)}>
                      {m.priority === "urgente" && <span className="mb-0.5 inline-block rounded bg-destructive px-1.5 text-[10px] font-extrabold text-destructive-foreground">URGENTE</span>}
                      {m.place && <p className="flex items-center gap-1 text-xs font-semibold"><MapPin className="size-3.5" /> {m.place}</p>}
                      <p>{m.body}</p>
                      <p className="text-xs text-muted-foreground">
                        {fmtDate(m.created_at)} {fmtTime(m.created_at)} · {m.target === "pessoas" ? (m.people ?? "Pessoas escolhidas") : m.roles ?? TARGET_LABEL[m.target]} · por {m.sender}
                      </p>
                      <p className="text-xs font-semibold text-primary">{readLine(m)} · {expanded ? "fechar" : "ver quem leu"}</p>
                    </button>
                    {expanded && (
                      <div className="mt-2 space-y-1.5 border-t pt-2">
                        {board.isLoading ? <p className="text-xs text-muted-foreground">Carregando…</p> : (
                          <ul className="space-y-1 text-xs">
                            {who.map((r) => (
                              <li key={r.id} className="flex items-center justify-between gap-2">
                                <span className="truncate">{r.full_name ?? "Profissional"}{r.role_label ? ` · ${r.role_label}` : ""}</span>
                                <span className="shrink-0 font-semibold">
                                  {r.response === "indo" ? "Está indo" : r.response === "ok" ? "Ciente" : r.response === "nao_consigo" ? `Não consegue${r.response_note ? `: ${r.response_note}` : ""}` : r.response === "texto" ? `“${r.response_note ?? ""}”` : r.read_at ? `Leu ${fmtTime(r.read_at)}` : "Não leu"}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                        {m.read < m.seen && <Button size="sm" variant="outline" onClick={() => void remind(m.id)}><BellRing /> Lembrar quem não leu ({m.seen - m.read})</Button>}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Link2, Siren, Star } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PersonPhoto } from "@/components/hired-team";
import { RatingBadgeView, useRatingBadges } from "@/components/rating-badge";
import { brl, errMsg, fmtTime } from "@/lib/format";
import { callShareText, callShareUrl, shareLink } from "@/lib/share";
import { canCallSubstitute, defaultArriveBy, SOURCE_LABEL } from "@/lib/substitute";
import { cn } from "@/lib/utils";
import type { PostgrestSingleResponse } from "@supabase/supabase-js";
import type { Database, Json } from "@/integrations/supabase/types";

// The generated RPC types omit SQL nullability for the required role argument.
const substituteRpc = supabase.rpc.bind(supabase) as (
  name: "call_substitutes",
  args: Omit<Database["public"]["Functions"]["call_substitutes"]["Args"], "_role"> & { _role: string | null },
) => PromiseLike<PostgrestSingleResponse<Json>>;

type Role = { id: string; label: string; pay_amount: number };
const sel = "h-10 w-full rounded-xl border border-input bg-card px-3 text-sm";
const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;

/** Button + dialog on the company job page while the event is on (from 3 h before until 30 min before the end). */
type EventInfo = { eventTitle: string; eventCity: string; payAmount: number };
export function SubstituteCallButton({ jobId, startsAt, endsAt, status, roles, ...info }: { jobId: string; startsAt: string; endsAt: string; status: string; roles: Role[] } & EventInfo) {
  const [open, setOpen] = useState(false);
  // Only while the job is live (not "Encerrada"/draft) and in the time window.
  if (status === "closed" || status === "draft" || !canCallSubstitute(startsAt, endsAt)) return null;
  return (
    <>
      <Button variant="cta" onClick={() => setOpen(true)}><Siren /> Chamar substituto</Button>
      {open && <SubstituteDialog jobId={jobId} endsAt={endsAt} roles={roles} {...info} onClose={() => setOpen(false)} />}
    </>
  );
}

function SubstituteDialog({ jobId, endsAt, roles, eventTitle, eventCity, payAmount, onClose }: { jobId: string; endsAt: string; roles: Role[]; onClose: () => void } & EventInfo) {
  const qc = useQueryClient();
  const [role, setRole] = useState(roles.length === 1 ? roles[0]!.id : "");
  const [spots, setSpots] = useState("1");
  const [arrive, setArrive] = useState(() => hhmm(defaultArriveBy(endsAt)));
  const [note, setNote] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState("");
  const [announce, setAnnounce] = useState(false);
  const [withLink, setWithLink] = useState(true);
  const [shared, setShared] = useState<{ url: string; text: string } | null>(null);
  const opts = useQuery({
    queryKey: ["substitute-options", jobId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("substitute_options", { _job: jobId });
      if (error) throw error;
      return data ?? [];
    },
  });
  const badges = useRatingBadges((opts.data ?? []).map((o) => o.professional_id));
  const list = useMemo(() => (opts.data ?? []).filter((o) => !filter || (o.full_name ?? "").toLowerCase().includes(filter.toLowerCase())), [opts.data, filter]);
  const free = list.filter((o) => !o.busy);
  const reserve = new Set((opts.data ?? []).filter((o) => o.source === "reserva").map((o) => o.professional_id));
  const onlyReserve = picked.size > 0 && [...picked].every((id) => reserve.has(id));
  const roleObj = roles.find((r) => r.id === role);
  const arriveDate = () => {
    // "chegar até" is today's (or tonight's) clock time: if it is earlier than now, it means after midnight
    const [h, m] = arrive.split(":").map(Number);
    const when = new Date(); when.setHours(h ?? 0, m ?? 0, 0, 0);
    if (when.getTime() < Date.now() - 5 * 60_000) when.setDate(when.getDate() + 1);
    return when;
  };
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const send = useMutation({
    mutationFn: async () => {
      const when = arriveDate();
      const { data, error } = await substituteRpc("call_substitutes", {
        _job: jobId, _role: role || null, _pros: [...picked], _spots: Math.max(1, Number(spots) || 1),
        _arrive_by: when.toISOString(), ...(note.trim() ? { _note: note.trim() } : {}),
        _announce: announce, _share_link: withLink,
      });
      if (error) throw error;
      return data as unknown as { invited: number; announced: number; link_token: string | null };
    },
    onSuccess: (r) => {
      const total = r.invited + r.announced;
      toast.success(total ? `Chamado enviado para ${total} ${total === 1 ? "pessoa" : "pessoas"}. Quem aceitar primeiro já entra confirmado.` : "Chamado criado. Agora mande o link.");
      void qc.invalidateQueries({ queryKey: ["substitute-calls", jobId] });
      if (r.link_token) {
        setShared({ url: callShareUrl(window.location.origin, r.link_token), text: callShareText(roleObj?.label ?? "Profissional", eventTitle, eventCity, arrive, brl(roleObj?.pay_amount ?? payAmount)) });
      } else onClose();
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  const direct = useMutation({
    mutationFn: async () => {
      const { data, error } = await (supabase.rpc as unknown as (n: string, a: Record<string, unknown>) => PromiseLike<{ data: unknown; error: unknown }>)("hire_from_reserve_now", {
        _job: jobId, _role: role || null, _pros: [...picked], _arrive_by: arriveDate().toISOString(), ...(note.trim() ? { _note: note.trim() } : {}),
      });
      if (error) throw error;
      return data as { hired: number; skipped: { name: string; reason: string }[] };
    },
    onSuccess: (r) => {
      if (r.hired) toast.success(`${r.hired} da reserva ${r.hired === 1 ? "contratada" : "contratadas"}. Receberam um aviso urgente.`);
      r.skipped.forEach((x) => toast.error(`${x.name}: ${x.reason}`));
      void qc.invalidateQueries({ queryKey: ["substitute-calls", jobId] });
      void qc.invalidateQueries({ queryKey: ["job-pipeline", jobId] });
      if (r.hired) onClose();
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  const pending = send.isPending || direct.isPending;

  if (shared) return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Mande o link</DialogTitle>
          <DialogDescription>Qualquer profissional com cadastro aprovado que abrir o link pode aceitar. Os primeiros entram contratados e confirmados.</DialogDescription>
        </DialogHeader>
        <Input readOnly value={shared.url} onFocus={(e) => e.currentTarget.select()} />
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => { void navigator.clipboard?.writeText(shared.url).then(() => toast.success("Link copiado")); }}>Copiar link</Button>
          <Button variant="cta" onClick={() => void shareLink(shared.text, shared.url)}>Enviar no WhatsApp</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !pending) onClose(); }}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Chamar substituto</DialogTitle>
          <DialogDescription>Escolha quem chamar. Todos recebem um aviso urgente; quem aceitar primeiro é contratado e já fica confirmado, até completar as vagas.</DialogDescription>
        </DialogHeader>
        <div className="grid grid-cols-2 gap-3">
          {roles.length > 0 && (
            <label className="col-span-2 space-y-1 text-sm font-semibold">Função
              <select className={sel} value={role} onChange={(e) => setRole(e.target.value)}>
                <option value="">Escolha…</option>
                {roles.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
              </select>
            </label>
          )}
          <label className="space-y-1 text-sm font-semibold">Quantas pessoas
            <Input type="number" min={1} max={50} value={spots} onChange={(e) => setSpots(e.target.value)} />
          </label>
          <label className="space-y-1 text-sm font-semibold">Chegar até
            <Input type="time" value={arrive} onChange={(e) => setArrive(e.target.value)} />
          </label>
          <label className="col-span-2 space-y-1 text-sm font-semibold">Recado <span className="font-normal text-muted-foreground">(opcional)</span>
            <Textarea rows={2} maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Ex.: entrada pelo portão 2, procurar a Júlia." />
          </label>
        </div>
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <Input placeholder="Buscar pelo nome" value={filter} onChange={(e) => setFilter(e.target.value)} />
            <Button size="sm" variant="outline" disabled={!free.length} onClick={() => setPicked(new Set(free.map((o) => o.professional_id)))}>Todos ({free.length})</Button>
            {reserve.size > 0 && <Button size="sm" variant="outline" onClick={() => setPicked(new Set(free.filter((o) => o.source === "reserva").map((o) => o.professional_id)))}>Reserva ({reserve.size})</Button>}
          </div>
          {opts.isLoading ? <p className="text-sm text-muted-foreground">Carregando…</p> : !list.length ? (
            <p className="rounded-xl bg-muted p-3 text-sm">Ninguém para chamar ainda. Aparecem aqui quem se candidatou a este evento, seus favoritos, suas equipes e quem já trabalhou com você.</p>
          ) : (
            <ul className="max-h-72 space-y-1 overflow-y-auto">
              {list.map((o) => (
                <li key={o.professional_id}>
                  <label className={cn("flex items-center gap-3 rounded-xl border p-2", o.busy && "opacity-60", picked.has(o.professional_id) && "border-primary bg-primary-soft/40")}>
                    <input type="checkbox" className="size-5" disabled={o.busy} checked={picked.has(o.professional_id)} onChange={() => toggle(o.professional_id)} aria-label={`Chamar ${o.full_name ?? "profissional"}`} />
                    <PersonPhoto path={o.avatar_url} name={o.full_name} className="size-10 text-sm" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold">{o.full_name ?? "Profissional"}{o.source === "reserva" && <span className="ml-1.5 rounded bg-primary px-1.5 py-0.5 text-[10px] font-extrabold uppercase text-primary-foreground">Reserva</span>}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {o.busy ? "Já tem outro trabalho neste horário" : [SOURCE_LABEL[o.source] ?? o.source, o.city, `${o.completed_jobs} eventos`].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    <RatingBadgeView b={badges.data?.get(o.professional_id)} className="shrink-0" />
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="space-y-2 rounded-xl bg-muted p-3 text-sm">
          <label className="flex items-start gap-2"><input type="checkbox" className="mt-0.5 size-5" checked={withLink} onChange={(e) => setWithLink(e.target.checked)} />
            <span><strong>Gerar link para mandar no WhatsApp</strong><span className="block text-xs text-muted-foreground">Quem tiver o link e cadastro aprovado pode aceitar.</span></span></label>
          <label className="flex items-start gap-2"><input type="checkbox" className="mt-0.5 size-5" checked={announce} onChange={(e) => setAnnounce(e.target.checked)} />
            <span><strong>Anunciar perto do evento</strong><span className="block text-xs text-muted-foreground">Aviso urgente para profissionais desta função a até 20 km.</span></span></label>
        </div>
        {onlyReserve && (
          <p className="rounded-xl border-2 border-primary bg-primary-soft/40 p-3 text-sm">Você marcou só gente da <strong>reserva</strong>. Elas toparam ficar de prontidão: dá para <strong>contratar direto</strong>, sem esperar resposta. Recebem um aviso urgente e podem dizer “Não posso ir”.</p>
        )}
        <DialogFooter className="flex-wrap gap-2">
          <Button variant="ghost" disabled={pending} onClick={onClose}>Voltar</Button>
          {onlyReserve && (
            <Button variant="outline" disabled={pending || (roles.length > 0 && !role)} onClick={() => direct.mutate()}>
              {direct.isPending ? "Contratando…" : `Contratar direto (${picked.size})`}
            </Button>
          )}
          <Button variant="cta" disabled={pending || (!picked.size && !announce && !withLink) || (roles.length > 0 && !role)} onClick={() => send.mutate()}>
            {send.isPending ? "Enviando…" : picked.size ? `Chamar ${picked.size} ${picked.size === 1 ? "pessoa" : "pessoas"}` : withLink ? "Criar chamado e link" : "Anunciar"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Calls already made for the job: who accepted, how many spots are left. */
export function SubstituteCalls({ jobId, canClose }: { jobId: string; canClose: boolean }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["substitute-calls", jobId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("job_substitute_calls", { _job: jobId });
      if (error) throw error;
      return data ?? [];
    },
    refetchInterval: 20_000,
  });
  if (!q.data?.length) return null;
  async function copyLink(id: string) {
    const { data, error } = await supabase.rpc("substitute_call_link", { _call: id });
    if (error) { toast.error(errMsg(error)); return; }
    if (!data) { toast.info("Este chamado foi criado sem link."); return; }
    await shareLink("URGENTE na GiraJob: vaga para agora. Quem aceitar primeiro fica com a vaga:", callShareUrl(window.location.origin, data));
  }
  async function close(id: string) {
    const { error } = await supabase.rpc("close_substitute_call", { _call: id });
    if (error) toast.error(errMsg(error)); else { toast.success("Chamado encerrado"); void qc.invalidateQueries({ queryKey: ["substitute-calls", jobId] }); }
  }
  return (
    <section aria-labelledby="subs-titulo" className="rounded-2xl border bg-card p-4 shadow-card">
      <h2 id="subs-titulo" className="mb-2 text-lg font-extrabold">Chamados de substituto</h2>
      <ul className="space-y-2">
        {q.data.map((c) => {
          const names = (Array.isArray(c.accepted) ? c.accepted : []) as { name: string | null }[];
          return (
            <li key={c.call_id} className="space-y-2 rounded-xl border p-3 text-sm">
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0">
                  <strong className="break-words">{c.role_label}</strong>
                  <span className="block text-muted-foreground">
                    {c.filled} de {c.spots} {c.spots === 1 ? "vaga" : "vagas"} · chegar até {fmtTime(c.arrive_by)} · criado às {fmtTime(c.created_at)}
                  </span>
                </span>
                <span className={cn("shrink-0 rounded-md px-2 py-0.5 text-xs font-bold", c.open ? "bg-cta-soft text-cta-ink" : "bg-muted text-muted-foreground")}>{c.open ? "Aguardando" : c.filled >= c.spots ? "Completo" : "Encerrado"}</span>
              </div>
              <p className="text-xs text-muted-foreground">
                {calledText(c.invited)}{c.declined ? ` · ${c.declined} não ${c.declined === 1 ? "pode" : "podem"}` : ""}{names.length ? ` · aceitaram: ${names.map((n) => n.name ?? "Profissional").join(", ")}` : ""}
              </p>
              {c.open && canClose && (
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" onClick={() => void copyLink(c.call_id)}><Link2 /> Link</Button>
                  <Button size="sm" variant="ghost" onClick={() => void close(c.call_id)}>Encerrar</Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** How many people got the call ("Ninguém avisado" tells the company to share the link instead). */
export function calledText(n: number): string {
  if (!n) return "Ninguém foi avisado: não há profissional da função disponível por perto. Use o link para divulgar.";
  return n === 1 ? "1 pessoa avisada" : `${n} pessoas avisadas`;
}

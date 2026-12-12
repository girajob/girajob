import { useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Siren, Star } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PersonPhoto } from "@/components/hired-team";
import { errMsg, fmtTime } from "@/lib/format";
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
export function SubstituteCallButton({ jobId, startsAt, endsAt, roles }: { jobId: string; startsAt: string; endsAt: string; roles: Role[] }) {
  const [open, setOpen] = useState(false);
  if (!canCallSubstitute(startsAt, endsAt)) return null;
  return (
    <>
      <Button variant="cta" onClick={() => setOpen(true)}><Siren /> Chamar substituto</Button>
      {open && <SubstituteDialog jobId={jobId} endsAt={endsAt} roles={roles} onClose={() => setOpen(false)} />}
    </>
  );
}

function SubstituteDialog({ jobId, endsAt, roles, onClose }: { jobId: string; endsAt: string; roles: Role[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [role, setRole] = useState(roles.length === 1 ? roles[0]!.id : "");
  const [spots, setSpots] = useState("1");
  const [arrive, setArrive] = useState(() => hhmm(defaultArriveBy(endsAt)));
  const [note, setNote] = useState("");
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState("");
  const opts = useQuery({
    queryKey: ["substitute-options", jobId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("substitute_options", { _job: jobId });
      if (error) throw error;
      return data ?? [];
    },
  });
  const list = useMemo(() => (opts.data ?? []).filter((o) => !filter || (o.full_name ?? "").toLowerCase().includes(filter.toLowerCase())), [opts.data, filter]);
  const free = list.filter((o) => !o.busy);
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const send = useMutation({
    mutationFn: async () => {
      // "chegar até" is today's (or tonight's) clock time: if it is earlier than now, it means after midnight
      const [h, m] = arrive.split(":").map(Number);
      const when = new Date(); when.setHours(h ?? 0, m ?? 0, 0, 0);
      if (when.getTime() < Date.now() - 5 * 60_000) when.setDate(when.getDate() + 1);
      const { data, error } = await substituteRpc("call_substitutes", {
        _job: jobId, _role: role || null, _pros: [...picked], _spots: Math.max(1, Number(spots) || 1),
        _arrive_by: when.toISOString(), ...(note.trim() ? { _note: note.trim() } : {}),
      });
      if (error) throw error;
      return data as unknown as { invited: number };
    },
    onSuccess: (r) => {
      toast.success(`Chamado enviado para ${r.invited} ${r.invited === 1 ? "pessoa" : "pessoas"}. Quem aceitar primeiro já entra confirmado.`);
      void qc.invalidateQueries({ queryKey: ["substitute-calls", jobId] });
      onClose();
    },
    onError: (e) => toast.error(errMsg(e)),
  });

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !send.isPending) onClose(); }}>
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
                      <span className="block truncate text-sm font-bold">{o.full_name ?? "Profissional"}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {o.busy ? "Já tem outro trabalho neste horário" : [SOURCE_LABEL[o.source] ?? o.source, o.city, `${o.completed_jobs} eventos`].filter(Boolean).join(" · ")}
                      </span>
                    </span>
                    {o.rating != null && <span className="flex items-center gap-0.5 text-xs font-bold"><Star className="size-3.5 fill-cta text-cta" />{String(o.rating).replace(".", ",")}</span>}
                  </label>
                </li>
              ))}
            </ul>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" disabled={send.isPending} onClick={onClose}>Voltar</Button>
          <Button variant="cta" disabled={send.isPending || !picked.size || (roles.length > 0 && !role)} onClick={() => send.mutate()}>
            {send.isPending ? "Enviando…" : `Chamar ${picked.size || ""} ${picked.size === 1 ? "pessoa" : "pessoas"}`.replace("  ", " ")}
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
            <li key={c.call_id} className="flex flex-wrap items-center gap-2 rounded-xl border p-3 text-sm">
              <span className="min-w-0 flex-1">
                <strong>{c.role_label}</strong> · {c.filled} de {c.spots} {c.spots === 1 ? "vaga" : "vagas"} · chegar até {fmtTime(c.arrive_by)}
                <span className="block text-xs text-muted-foreground">
                  {c.invited} chamados{c.declined ? `, ${c.declined} não podem` : ""}{names.length ? ` · aceitaram: ${names.map((n) => n.name ?? "Profissional").join(", ")}` : ""}
                </span>
              </span>
              <span className={cn("rounded-md px-2 py-0.5 text-xs font-bold", c.open ? "bg-cta-soft text-cta-ink" : "bg-muted text-muted-foreground")}>{c.open ? "Aguardando" : c.filled >= c.spots ? "Completo" : "Encerrado"}</span>
              {c.open && canClose && <Button size="sm" variant="ghost" onClick={() => void close(c.call_id)}>Encerrar</Button>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

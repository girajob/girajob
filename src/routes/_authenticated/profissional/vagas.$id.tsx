import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, CalendarDays, CheckCircle2, Clock, MapPin, Tag, Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { EmptyState, Spinner, StatusPill } from "@/components/gj";
import { jobQuery, myApplicationsQuery } from "@/lib/pro-queries";
import { useMediaUrl } from "@/lib/media";
import { brl, errMsg, fmtDate, fmtTime } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/profissional/vagas/$id")({
  head: () => ({ meta: [{ title: "Escolher cargo e candidatar-se — GiraJob" }, { name: "description", content: "Escolha o cargo, confira o valor e horário e envie sua candidatura ao evento." }, { property: "og:title", content: "Escolher cargo e candidatar-se — GiraJob" }, { property: "og:description", content: "Candidaturas para cargos de eventos GiraJob." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: JobDetail,
});

function JobDetail() {
  const { id } = Route.useParams();
  const qc = useQueryClient();
  const job = useQuery(jobQuery(id));
  const mine = useQuery(myApplicationsQuery);
  const roles = useQuery({
    queryKey: ["job-roles", id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("job_roles")
        .select("*, professional_categories(name)")
        .eq("job_id", id)
        .order("created_at");
      if (error) throw error;
      return data;
    },
  });
  const banner = useMediaUrl(job.data?.banner_url);
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [roleId, setRoleId] = useState("");
  const selectedRole = roles.data?.find((r) => r.id === roleId);

  useEffect(() => { supabase.rpc("track_job_event", { _job: id, _type: "view" }); }, [id]);

  if (job.isLoading) return <Spinner />;
  const j = job.data;
  if (!j) return <EmptyState icon={Tag} title="Vaga não encontrada" />;
  const app = mine.data?.find((a) => a.job_id === id && a.status !== "withdrawn");
  const accepting = j.status === "published" && new Date(j.starts_at) > new Date()
    && (!j.application_deadline || new Date(j.application_deadline) > new Date());

  async function apply() {
    if (roles.data?.length && !selectedRole) { toast.error("Escolha o cargo para se candidatar"); return; }
    setBusy(true);
    const { error } = await supabase.rpc("apply_to_job_role", { _job: id, ... (selectedRole ? { _role: selectedRole.id } : {}), _message: msg });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    setOpen(false);
    toast.success("Candidatura enviada!");
    qc.invalidateQueries({ queryKey: ["my-applications"] });
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Link to="/profissional/explorar" className="inline-flex items-center gap-1 text-sm font-semibold text-primary"><ArrowLeft className="size-4" /> Voltar</Link>
      <div className="relative h-44 overflow-hidden rounded-3xl bg-hero">
        {banner && <img src={banner} alt="" className="absolute inset-0 size-full object-cover" />}
        <div className="absolute left-4 top-4"><StatusPill status={j.status} /></div>
      </div>
      <div>
        <h1 className="text-3xl font-extrabold">{j.title}</h1>
        <p className="text-muted-foreground">{j.venue_name} · {j.companies?.name}</p>
      </div>
      <div className="grid grid-cols-2 gap-3 rounded-2xl border bg-card p-4 shadow-card sm:grid-cols-3">
        <Info icon={CalendarDays} label="Data" value={fmtDate(j.starts_at)} />
        <Info icon={Clock} label="Horário" value={`${fmtTime(j.starts_at)}–${fmtTime(j.ends_at)}`} />
        <Info icon={MapPin} label="Local" value={`${j.city}/${j.state}`} />
        <Info icon={Tag} label="Categoria" value={j.professional_categories?.name ?? "Geral"} />
        <Info icon={Users} label="Vagas" value={String(j.positions)} />
        <div><div className="text-xs font-semibold text-muted-foreground">Remuneração</div><div className="font-display text-2xl font-extrabold text-cta-ink">{roles.data?.length ? "Por cargo" : brl(j.pay_amount)}</div></div>
      </div>
      {!!roles.data?.length && (
        <section>
          <h2 className="mb-2 text-lg font-bold">Cargos deste evento</h2>
          <div className="space-y-2">
            {roles.data.map((r) => (
              <div key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card p-3 text-sm shadow-card">
                <div>
                  <span className="font-bold">{r.label}</span>
                  <span className="ml-2 text-muted-foreground">
                    {r.professional_categories?.name ?? "Geral"} · {r.positions} vaga(s)
                  </span>
                </div>
                <div className="text-right">
                  <span className="font-display font-extrabold text-cta-ink">{brl(r.pay_amount)}</span>
                  {r.entry_time && <span className="ml-2 text-xs text-muted-foreground">entrada às {String(r.entry_time).slice(0, 5)}</span>}
                </div>
                {!app && <Button size="sm" variant="outline" disabled={!accepting} onClick={() => { setRoleId(r.id); setOpen(true); }}>Candidatar-se a {r.label}</Button>}
              </div>
            ))}
          </div>
        </section>
      )}
      {[["Descrição", j.description], ["Requisitos", j.requirements], ["Benefícios", j.benefits]].map(([t, v]) => v ? (
        <section key={t}><h2 className="mb-1 text-lg font-bold">{t}</h2><p className="whitespace-pre-line text-sm">{v}</p></section>
      ) : null)}
      {j.application_deadline && <p className="text-sm text-muted-foreground">Candidaturas até {fmtDate(j.application_deadline)} às {fmtTime(j.application_deadline)}</p>}
      <p className="text-xs text-muted-foreground">O endereço completo é informado após a contratação.</p>
      <div className="sticky bottom-20 md:bottom-4">
        {app ? (
          <div className="flex items-center gap-2 rounded-2xl bg-success-soft p-4 font-semibold text-success">
            <CheckCircle2 className="size-5" /> Você já se candidatou{app.job_roles?.label ? ` a ${app.job_roles.label}` : ""} · <StatusPill status={app.status} />
          </div>
        ) : (
          <Button variant="cta" size="lg" className="w-full" disabled={!accepting || roles.isLoading || roles.isError}
            onClick={() => { setOpen(true); supabase.rpc("track_job_event", { _job: id, _type: "apply_started" }); }}>
            {accepting ? "Candidatar-se" : "Esta vaga não está aceitando candidaturas"}
          </Button>
        )}
      </div>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Confirmar candidatura</DialogTitle></DialogHeader>
          {!!roles.data?.length && <label className="space-y-2 text-sm font-semibold">Cargo da candidatura<select aria-label="Cargo da candidatura" className="h-10 w-full rounded-lg border border-input bg-card px-3" value={roleId} onChange={(e) => setRoleId(e.target.value)}><option value="">Selecione o cargo…</option>{roles.data.map((r) => <option key={r.id} value={r.id}>{r.label} · {brl(r.pay_amount)} · entrada {r.entry_time?.slice(0,5) ?? fmtTime(j.starts_at)}</option>)}</select></label>}
          <p className="text-sm text-muted-foreground">{j.title} · {fmtDate(j.starts_at)} · entrada {selectedRole?.entry_time?.slice(0,5) ?? fmtTime(j.starts_at)}–{fmtTime(j.ends_at)} · {brl(selectedRole?.pay_amount ?? j.pay_amount)}</p>
          <Textarea placeholder="Mensagem para o contratante (opcional)" value={msg} onChange={(e) => setMsg(e.target.value)} maxLength={1000} />
          <DialogFooter><Button variant="cta" disabled={busy || (!!roles.data?.length && !selectedRole)} onClick={apply}>{busy ? "Enviando…" : "Enviar candidatura"}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Info({ icon: I, label, value }: { icon: typeof Tag; label: string; value: string }) {
  return (
    <div>
      <div className="flex items-center gap-1 text-xs font-semibold text-muted-foreground"><I className="size-3.5" />{label}</div>
      <div className="font-bold">{value}</div>
    </div>
  );
}

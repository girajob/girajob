import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Building2, CheckCircle2, ShieldCheck, UserRound, UserPlus, XCircle } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { EmptyState, PageHeader, Spinner, StatusPill } from "@/components/gj";
import { useMediaUrl } from "@/lib/media";
import { ProDocuments } from "@/components/admin-pro-documents";
import { identityVerdict } from "@/lib/face-rules";
import { errMsg, fmtDate, fmtTime } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/admin/cadastros")({
  head: () => ({ meta: [{ title: "Cadastros — GiraJob" }] }),
  component: Cadastros,
});

type Reg = { kind: string; id: string; name: string | null; account_type: string | null; city: string | null; state: string | null; created_at: string };
type Pending = {
  professional_id: string; full_name: string | null; avatar_url: string | null; phone: string | null; email: string | null;
  city: string | null; state: string | null; birth_date: string | null; cpf_end: string | null; bio: string | null;
  experience_years: number | null; functions: string[]; submitted_at: string; created_at: string; referred_by_name: string | null;
  approved_at?: string;
};

const TYPE_LABEL: Record<string, string> = { professional: "Profissional", contractor: "Contratante", admin: "Administrador", seller: "Vendedor" };
const REASONS = ["A foto não mostra o rosto com clareza.", "Faltam dados: confira CPF, telefone e endereço.", "Não conseguimos confirmar a sua identidade. Fale com a GiraJob."];

const age = (d: string | null) => (d ? Math.floor((Date.now() - new Date(d).getTime()) / (365.25 * 86400_000)) : null);

function Cadastros() {
  const [days, setDays] = useState(7);
  const pending = useQuery({
    queryKey: ["admin-pending-pros"],
    queryFn: async () => { const { data, error } = await supabase.rpc("admin_pending_professionals"); if (error) throw error; return (data ?? []) as Pending[]; },
  });
  // Approved on the spot by the sign-up (selfie matches the ID, data checks out): GiraJob still looks at them here.
  const auto = useQuery({
    queryKey: ["admin-auto-approved"],
    queryFn: async () => { const { data, error } = await supabase.rpc("admin_auto_approved_professionals"); if (error) throw error; return (data ?? []) as Pending[]; },
  });
  const autoOn = useQuery({
    queryKey: ["admin-auto-approval-setting"],
    queryFn: async () => { const { data, error } = await supabase.rpc("admin_auto_approval_setting"); if (error) throw error; return !!data; },
  });
  const qc = useQueryClient();
  async function switchAuto(on: boolean) {
    const { error } = await supabase.rpc("admin_set_auto_approval", { _on: on });
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(on ? "Aprovação automática ligada" : "Aprovação automática desligada: todo cadastro passa pela fila");
    void qc.invalidateQueries({ queryKey: ["admin-auto-approval-setting"] });
  }
  const ids = [...(pending.data ?? []), ...(auto.data ?? [])].map((p) => p.professional_id);
  const checks = useQuery({
    queryKey: ["admin-identity-checks", ids.join(",")],
    enabled: ids.length > 0,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_identity_checks", { _ids: ids });
      if (error) throw error;
      return new Map((data ?? []).map((r) => [r.professional_id, r.selfie_doc_distance] as const));
    },
  });
  const regs = useQuery({
    queryKey: ["admin-registrations", days],
    queryFn: async () => { const { data, error } = await supabase.rpc("admin_new_registrations", { _days: days }); if (error) throw error; return data as Reg[]; },
  });

  return (
    <div className="space-y-8">
      <PageHeader title="Cadastros" subtitle="Profissionais esperando aprovação e quem chegou recentemente." />

      <section className="space-y-3">
        <h2 className="flex items-center gap-2 text-xl font-extrabold"><ShieldCheck className="size-5 text-primary" /> Para aprovar {pending.data?.length ? <span className="rounded-full bg-cta px-2 text-sm text-white">{pending.data.length}</span> : null}</h2>
        {pending.isLoading ? <Spinner /> : pending.isError ? <p role="alert" className="text-destructive">Não foi possível carregar a fila.</p> : !pending.data?.length ? (
          <p className="rounded-2xl border bg-card p-4 text-sm text-muted-foreground shadow-card">Ninguém esperando aprovação agora.</p>
        ) : (
          <ul className="space-y-3">{pending.data.map((p) => <PendingCard key={p.professional_id} p={p} check={checks.data?.get(p.professional_id)} />)}</ul>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 text-xl font-extrabold"><CheckCircle2 className="size-5 text-success" /> Aprovados automaticamente: conferir {auto.data?.length ? <span className="rounded-full bg-cta px-2 text-sm text-white">{auto.data.length}</span> : null}</h2>
          <label className="flex items-center gap-2 text-sm font-semibold">
            <Switch checked={autoOn.data ?? false} disabled={autoOn.isLoading} onCheckedChange={(v) => void switchAuto(v)} aria-label="Aprovação automática" />
            Aprovação automática
          </label>
        </div>
        <p className="rounded-xl bg-warning/15 p-3 text-sm font-semibold">A aprovação automática está pausada por segurança: a comparação da selfie com o documento era feita no celular da pessoa e podia ser burlada. Por enquanto todo cadastro novo passa pela fila acima.</p>
        <p className="text-sm text-muted-foreground">Entram aqui quem mandou selfie e documento com a selfie conferindo com a foto, maior de 18 e CPF válido e não repetido. A pessoa já pode se candidatar; confira a foto e o documento e toque em Conferido, ou recuse com o motivo. Reenvio depois de recusa sempre vai para a fila acima.</p>
        {auto.isLoading ? <Spinner /> : auto.isError ? <p role="alert" className="text-destructive">Não foi possível carregar a lista.</p> : !auto.data?.length ? (
          <p className="rounded-2xl border bg-card p-4 text-sm text-muted-foreground shadow-card">Nada para conferir agora.</p>
        ) : (
          <ul className="space-y-3">{auto.data.map((p) => <PendingCard key={p.professional_id} p={p} check={checks.data?.get(p.professional_id)} auto />)}</ul>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xl font-extrabold">Chegaram recentemente</h2>
          <div className="flex gap-2">
            {[7, 30].map((d) => <Button key={d} variant={days === d ? "cta" : "outline"} size="sm" onClick={() => setDays(d)}>Últimos {d} dias</Button>)}
          </div>
        </div>
        <p className="text-sm text-muted-foreground">Para ter um vendedor, use o convite em <Link to="/admin/vendedores" className="font-semibold text-primary underline-offset-2 hover:underline">Vendedores e comissões</Link>.</p>
        {regs.isLoading ? <Spinner /> : !regs.data?.length ? (
          <EmptyState icon={UserPlus} title="Nenhum cadastro no período" text="Amplie o período para ver cadastros mais antigos." />
        ) : (
          <div className="space-y-2">
            {regs.data.map((r) => (
              <div key={`${r.kind}-${r.id}`} className="flex flex-wrap items-center gap-3 rounded-2xl border bg-card p-4 shadow-card">
                <div className="grid size-10 place-items-center rounded-xl bg-primary-soft text-primary">{r.kind === "company" ? <Building2 className="size-5" /> : <UserRound className="size-5" />}</div>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-bold">{r.name ?? "Sem nome"}</span>
                    <StatusPill status={r.kind === "company" ? "filled" : "applied"} label={r.kind === "company" ? "Empresa" : TYPE_LABEL[r.account_type ?? ""] ?? "Novo usuário"} />
                  </div>
                  <div className="text-xs text-muted-foreground">{r.city ? `${r.city}/${r.state}` : "Local não informado"} · {fmtDate(r.created_at)} {fmtTime(r.created_at)}</div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function PendingCard({ p, check, auto = false }: { p: Pending; check: number | null | undefined; auto?: boolean }) {
  const qc = useQueryClient();
  const photo = useMediaUrl(p.avatar_url);
  const [refusing, setRefusing] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  async function decide(approve: boolean) {
    setBusy(true);
    const { error } = await supabase.rpc("admin_review_professional", { _pro: p.professional_id, _approve: approve, ...(approve ? {} : { _reason: reason.trim() }) });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(approve ? `${(p.full_name ?? "Profissional").split(" ")[0]} aprovado(a) e avisado(a)` : "Cadastro recusado. A pessoa recebeu o motivo.");
    void qc.invalidateQueries({ queryKey: ["admin-pending-pros"] });
    void qc.invalidateQueries({ queryKey: ["admin-auto-approved"] });
    void qc.invalidateQueries({ queryKey: ["admin-nav-counts"] });
  }
  async function confirmChecked() {
    setBusy(true);
    const { error } = await supabase.rpc("admin_confirm_auto_approval", { _pro: p.professional_id });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success("Cadastro conferido");
    void qc.invalidateQueries({ queryKey: ["admin-auto-approved"] });
  }
  const years = age(p.birth_date);
  const underAge = years === null || years < 18;
  return (
    <li className="space-y-3 rounded-2xl border bg-card p-4 shadow-card">
      <div className="flex gap-4">
        <div className="grid size-20 shrink-0 place-items-center overflow-hidden rounded-2xl bg-primary-soft font-display text-2xl font-extrabold text-primary">
          {photo ? <img src={photo} alt={`Foto de ${p.full_name ?? "profissional"}`} className="size-full object-cover" /> : (p.full_name ?? "?").charAt(0)}
        </div>
        <div className="min-w-0 space-y-0.5 text-sm">
          <p className="text-lg font-extrabold">{p.full_name ?? "Sem nome"}{years ? <span className="ml-2 text-sm font-semibold text-muted-foreground">{years} anos</span> : null}</p>
          <p>{[p.city ? `${p.city}/${p.state}` : null, p.phone, p.email].filter(Boolean).join(" · ")}</p>
          <p className="text-muted-foreground">CPF {p.cpf_end ?? "não informado"} · {p.approved_at ? `aprovado automaticamente em ${fmtDate(p.approved_at)} ${fmtTime(p.approved_at)}` : `enviado em ${fmtDate(p.submitted_at)}`}{p.referred_by_name ? ` · indicado por ${p.referred_by_name}` : ""}</p>
          {!!p.functions.length && <p><strong>Funções:</strong> {p.functions.join(", ")}{p.experience_years ? ` · ${p.experience_years} anos de experiência` : ""}</p>}
          {p.bio && <p className="text-muted-foreground">{p.bio}</p>}
        </div>
      </div>
      <div className="space-y-1">
        <p className="text-sm font-semibold">Documento com foto</p>
        <IdentityHint distance={check} />
        <ProDocuments professionalId={p.professional_id} />
      </div>
      {underAge && <p role="alert" className="rounded-xl bg-destructive/10 p-2 text-sm font-semibold text-destructive">{years === null ? "Sem data de nascimento: não dá para aprovar." : `Tem ${years} anos: só maiores de 18 podem ser aprovados.`}</p>}
      {refusing ? (
        <div className="space-y-2 rounded-xl bg-muted p-3">
          <p className="text-sm font-semibold">Motivo da recusa (a pessoa vai ler)</p>
          <div className="flex flex-wrap gap-1.5">{REASONS.map((r) => <button key={r} type="button" onClick={() => setReason(r)} className="rounded-full border bg-background px-2.5 py-1 text-xs">{r}</button>)}</div>
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} placeholder="Explique o que precisa corrigir" />
          <div className="flex gap-2">
            <Button size="sm" variant="destructive" disabled={busy || !reason.trim()} onClick={() => void decide(false)}><XCircle /> Recusar cadastro</Button>
            <Button size="sm" variant="ghost" onClick={() => setRefusing(false)}>Cancelar</Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {auto
            ? <Button size="sm" variant="cta" disabled={busy} onClick={() => void confirmChecked()}><CheckCircle2 /> Conferido</Button>
            : <Button size="sm" variant="cta" disabled={busy || underAge} onClick={() => void decide(true)}><CheckCircle2 /> Aprovar</Button>}
          <Button size="sm" variant="outline" disabled={busy} onClick={() => { setRefusing(true); setReason(""); }}><XCircle /> Recusar</Button>
        </div>
      )}
    </li>
  );
}

function IdentityHint({ distance }: { distance: number | null | undefined }) {
  const v = identityVerdict(distance);
  const tone = { ok: "bg-success-soft text-success", warn: "bg-warning-soft text-warning", bad: "bg-destructive/10 text-destructive", muted: "bg-muted text-muted-foreground" }[v.tone];
  return <p className={`rounded-lg px-2 py-1 text-xs font-bold ${tone}`}>{v.text}</p>;
}

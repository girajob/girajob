import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Copy, MessageCircle, Send, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { PageHeader, Spinner } from "@/components/gj";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { errMsg, fmtDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { ACCESS, looksLikeEmail, teamInviteMessage, teamInviteUrl, type TeamAccess } from "@/lib/girajob-team";

/** Admin: GiraJob's own team — who is admin, who is a read-only partner, and invites. */
export const Route = createFileRoute("/_authenticated/admin/equipe")({
  head: () => ({ meta: [{ title: "Equipe GiraJob — GiraJob" }] }),
  component: Team,
});

type Member = { user_id: string; name: string; email: string; access: TeamAccess; since: string; last_seen: string | null; me: boolean };
type Invite = { id: string; token: string; email: string; name: string | null; access: TeamAccess; created_at: string; expires_at: string };

function Team() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["admin-girajob-team"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_girajob_team");
      if (error) throw error;
      return data as unknown as { members: Member[]; invites: Invite[] };
    },
  });
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [access, setAccess] = useState<TeamAccess>("socio");
  const [busy, setBusy] = useState(false);
  const [confirmAdmin, setConfirmAdmin] = useState<null | (() => void)>(null);
  const [change, setChange] = useState<{ m: Member; to: TeamAccess | null } | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ["admin-girajob-team"] });

  async function invite() {
    if (!looksLikeEmail(email)) { toast.error("Digite um e-mail válido"); return; }
    setBusy(true);
    const { data, error } = await supabase.rpc("admin_invite_team", { _email: email.trim(), _name: name.trim(), _access: access });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    const url = teamInviteUrl(window.location.origin, String(data));
    try { await navigator.clipboard.writeText(url); toast.success("Convite criado. Link copiado."); } catch { toast.success("Convite criado."); }
    setName(""); setEmail(""); setAccess("socio");
    refresh();
  }

  async function applyChange() {
    if (!change) return;
    // SQL accepts NULL to remove access; generated RPC argument types omit nullability.
    const { error } = await supabase.rpc("admin_set_team_access", { _user: change.m.user_id, _access: change.to as string });
    setChange(null);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(change.to ? "Acesso alterado" : "Acesso removido");
    refresh();
  }

  async function cancelInvite(id: string) {
    const { error } = await supabase.rpc("admin_cancel_team_invite", { _invite: id });
    if (error) { toast.error(errMsg(error)); return; }
    refresh();
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Equipe GiraJob" subtitle="Quem trabalha com você na GiraJob: admins (acesso total) e sócios (só visualizam os números). Toda mudança fica registrada e os outros admins são avisados."
        action={<Button asChild variant="outline"><Link to="/socio">Ver o painel do sócio</Link></Button>} />

      <section className="rounded-2xl border bg-card p-4 shadow-card">
        <h2 className="mb-3 font-extrabold">Convidar</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-sm font-semibold">Nome<Input className="mt-1" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Ex.: Gustavo" /></label>
          <label className="text-sm font-semibold">E-mail<Input className="mt-1" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="email@exemplo.com" /></label>
        </div>
        <div className="mt-3 grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="Tipo de acesso">
          {(["socio", "admin"] as const).map((a) => (
            <button key={a} type="button" role="radio" aria-checked={access === a} onClick={() => setAccess(a)}
              className={cn("rounded-xl border p-3 text-left text-sm", access === a ? "border-primary bg-primary-soft" : "bg-background")}>
              <strong className="block">{ACCESS[a].label}</strong>
              <span className="text-muted-foreground">{ACCESS[a].what}</span>
            </button>
          ))}
        </div>
        <p className="mt-3 text-xs text-muted-foreground">O link vale 7 dias e só funciona para quem entrar com esse e-mail.</p>
        <Button className="mt-3" variant="cta" disabled={busy || !email.trim()}
          onClick={() => (access === "admin" ? setConfirmAdmin(() => () => void invite()) : void invite())}>
          <Send /> {busy ? "Criando…" : "Criar convite"}
        </Button>
      </section>

      {q.isLoading ? <Spinner /> : q.data && (
        <>
          {q.data.invites.length > 0 && (
            <section className="rounded-2xl border bg-card shadow-card">
              <h2 className="border-b p-4 font-extrabold">Convites abertos</h2>
              <ul className="divide-y">
                {q.data.invites.map((i) => {
                  const url = teamInviteUrl(window.location.origin, i.token);
                  return (
                    <li key={i.id} className="flex flex-wrap items-center gap-2 p-4 text-sm">
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold">{i.name ?? i.email}</div>
                        <div className="text-muted-foreground">{i.email} · {ACCESS[i.access].label} · vale até {fmtDate(i.expires_at)}</div>
                      </div>
                      <Button size="sm" variant="outline" onClick={() => { void navigator.clipboard.writeText(url).then(() => toast.success("Link copiado")); }}><Copy /> Copiar link</Button>
                      <Button size="sm" variant="outline" asChild>
                        <a href={`https://wa.me/?text=${encodeURIComponent(teamInviteMessage(url, i.name, i.access))}`} target="_blank" rel="noreferrer"><MessageCircle /> WhatsApp</a>
                      </Button>
                      <Button size="icon" variant="ghost" aria-label={`Cancelar convite de ${i.email}`} onClick={() => void cancelInvite(i.id)}><Trash2 className="text-destructive" /></Button>
                    </li>
                  );
                })}
              </ul>
            </section>
          )}

          <section className="rounded-2xl border bg-card shadow-card">
            <h2 className="border-b p-4 font-extrabold">Quem está na equipe</h2>
            <ul className="divide-y">
              {q.data.members.map((m) => (
                <li key={m.user_id} className="flex flex-wrap items-center gap-3 p-4 text-sm">
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold">{m.name}{m.me ? " (você)" : ""}</div>
                    <div className="text-muted-foreground">{m.email}{m.last_seen ? ` · último acesso ${fmtDate(m.last_seen)}` : ""}</div>
                  </div>
                  <span className={cn("rounded-md px-2 py-0.5 text-xs font-bold", m.access === "admin" ? "bg-primary-soft text-primary" : "bg-muted text-muted-foreground")}>{ACCESS[m.access].label}</span>
                  {!m.me && (
                    <div className="flex gap-1">
                      <Button size="sm" variant="ghost" onClick={() => setChange({ m, to: m.access === "admin" ? "socio" : "admin" })}>
                        {m.access === "admin" ? "Mudar para sócio" : "Tornar admin"}
                      </Button>
                      <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setChange({ m, to: null })}>Tirar acesso</Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </>
      )}

      <Dialog open={!!confirmAdmin} onOpenChange={(o) => { if (!o) setConfirmAdmin(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>Convidar como admin?</DialogTitle>
            <DialogDescription>Admin vê e altera tudo: empresas, profissionais, CPF, chaves Pix, pagamentos e esta própria lista. Só convide quem precisa disso.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirmAdmin(null)}>Voltar</Button>
            <Button variant="destructive" onClick={() => { confirmAdmin?.(); setConfirmAdmin(null); }}>Sim, convidar como admin</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!change} onOpenChange={(o) => { if (!o) setChange(null); }}>
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>{change?.to === null ? `Tirar o acesso de ${change.m.name}?` : change?.to === "admin" ? `Tornar ${change.m.name} admin?` : `Mudar ${change?.m.name} para sócio?`}</DialogTitle>
            <DialogDescription>
              {change?.to === null ? "A pessoa deixa de ver o painel da GiraJob na hora. A conta dela continua existindo."
                : change?.to === "admin" ? ACCESS.admin.what : ACCESS.socio.what}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setChange(null)}>Voltar</Button>
            <Button variant={change?.to === "socio" ? "default" : "destructive"} onClick={() => void applyChange()}>Confirmar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

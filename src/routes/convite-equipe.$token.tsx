import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { ShieldCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Logo, Spinner } from "@/components/gj";
import { errMsg } from "@/lib/format";
import { ACCESS, clearTeamInvite, saveTeamInvite, type TeamAccess } from "@/lib/girajob-team";

export const Route = createFileRoute("/convite-equipe/$token")({
  ssr: false,
  head: () => ({ meta: [{ title: "Convite para a equipe GiraJob" }, { name: "robots", content: "noindex" }] }),
  component: TeamInvite,
});

type Info = { name: string | null; access: TeamAccess; email_hint: string; valid: boolean };

function TeamInvite() {
  const { token } = Route.useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const info = useQuery({
    queryKey: ["team-invite", token],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("girajob_invite_info", { _token: token });
      if (error) throw error;
      return data as unknown as Info | null;
    },
  });
  const user = useQuery({ queryKey: ["auth-user"], queryFn: async () => (await supabase.auth.getUser()).data.user });

  async function accept() {
    setBusy(true);
    const { data, error } = await supabase.rpc("accept_girajob_invite", { _token: token });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    clearTeamInvite();
    await qc.invalidateQueries({ queryKey: ["me"] });
    toast.success("Pronto! Você está na equipe GiraJob.");
    navigate({ to: data === "admin" ? "/admin" : "/socio" });
  }

  if (info.isLoading || user.isLoading) return <div className="grid min-h-dvh place-items-center"><Spinner /></div>;
  const i = info.data;
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 p-6">
      <div className="flex justify-center"><Logo /></div>
      {!i || !i.valid ? (
        <div className="space-y-3 text-center">
          <h1 className="font-display text-2xl font-extrabold">Este convite não vale mais</h1>
          <p className="text-muted-foreground">Ele já foi usado, foi cancelado ou passou de 7 dias. Peça um novo para quem te convidou.</p>
          <Button asChild variant="outline"><Link to="/" onClick={clearTeamInvite}>Ir para o GiraJob</Link></Button>
        </div>
      ) : (
        <>
          <div className="space-y-2 text-center">
            <h1 className="font-display text-2xl font-extrabold">{i.name ? `${i.name.split(" ")[0]}, você` : "Você"} foi convidado para a equipe GiraJob</h1>
            <p className="text-muted-foreground">Acesso: <strong className="text-foreground">{ACCESS[i.access].label}</strong></p>
          </div>
          <p className="rounded-2xl border bg-card p-4 text-sm">{ACCESS[i.access].what}</p>
          <p className="text-center text-sm text-muted-foreground">Entre com a conta do e-mail <strong>{i.email_hint}</strong>. Se ainda não tem conta, crie com esse e-mail.</p>
          {user.data ? (
            <Button variant="cta" size="lg" disabled={busy} onClick={() => void accept()}><ShieldCheck /> {busy ? "Entrando…" : "Aceitar convite"}</Button>
          ) : (
            <div className="grid gap-2">
              <Button asChild variant="cta" size="lg"><Link to="/auth" search={{ mode: "signup" }} onClick={() => saveTeamInvite(token)}>Criar minha conta</Link></Button>
              <Button asChild variant="outline" size="lg"><Link to="/auth" search={{ mode: "signin" }} onClick={() => saveTeamInvite(token)}>Já tenho conta</Link></Button>
            </div>
          )}
        </>
      )}
    </main>
  );
}

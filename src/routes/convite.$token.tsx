import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Check, Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { CompanyLogo, Spinner } from "@/components/gj";
import { errMsg } from "@/lib/format";
import { clearPendingInvite, PERMS, savePendingInvite } from "@/lib/team-access";

export const Route = createFileRoute("/convite/$token")({
  ssr: false,
  head: () => ({ meta: [{ title: "Convite da equipe — GiraJob" }, { name: "robots", content: "noindex" }] }),
  component: Invite,
});

type Info = { company: string; logo_url: string | null; name: string; perms: string[]; valid: boolean };

function Invite() {
  const { token } = Route.useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const info = useQuery({
    queryKey: ["invite", token],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("invite_info", { _token: token });
      if (error) throw error;
      return data as unknown as Info | null;
    },
  });
  const user = useQuery({ queryKey: ["auth-user"], queryFn: async () => (await supabase.auth.getUser()).data.user });

  async function accept() {
    setBusy(true);
    const { error } = await supabase.rpc("accept_company_invite", { _token: token });
    setBusy(false);
    clearPendingInvite();
    if (error) { toast.error(errMsg(error)); return; }
    await qc.invalidateQueries({ queryKey: ["me"] });
    toast.success("Pronto! Você já faz parte da equipe.");
    navigate({ to: "/portaria" });
  }

  if (info.isLoading || user.isLoading) return <div className="grid min-h-dvh place-items-center"><Spinner /></div>;
  const i = info.data;
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 p-6">
      {!i || !i.valid ? (
        <div className="space-y-3 text-center">
          <h1 className="font-display text-2xl font-extrabold">Este convite não vale mais</h1>
          <p className="text-muted-foreground">Ele já foi usado ou passou de 7 dias. Peça um novo link para quem convidou você.</p>
          <Button asChild variant="outline"><Link to="/" onClick={clearPendingInvite}>Ir para o GiraJob</Link></Button>
        </div>
      ) : (
        <>
          <div className="flex flex-col items-center gap-3 text-center">
            <CompanyLogo name={i.company} path={i.logo_url} size="lg" />
            <h1 className="font-display text-2xl font-extrabold">{i.company} convidou você para a equipe</h1>
            <p className="text-muted-foreground">Olá, {i.name.split(" ")[0]}! Com o seu próprio celular, você vai poder:</p>
          </div>
          <ul className="space-y-2 rounded-2xl border bg-card p-4">
            {PERMS.filter((p) => i.perms.includes(p.id)).map((p) => (
              <li key={p.id} className="flex gap-2 text-sm"><Check className="mt-0.5 size-4 shrink-0 text-success" /><span><strong>{p.label}</strong><span className="block text-muted-foreground">{p.what}</span></span></li>
            ))}
          </ul>
          {user.data ? (
            <Button variant="cta" size="lg" disabled={busy} onClick={() => void accept()}><Users /> {busy ? "Entrando…" : "Aceitar e entrar"}</Button>
          ) : (
            <div className="grid gap-2">
              <Button asChild variant="cta" size="lg"><Link to="/auth" search={{ mode: "signup" }} onClick={() => savePendingInvite(token)}>Criar minha conta</Link></Button>
              <Button asChild variant="outline" size="lg"><Link to="/auth" search={{ mode: "signin" }} onClick={() => savePendingInvite(token)}>Já tenho conta no GiraJob</Link></Button>
            </div>
          )}
          <p className="text-center text-xs text-muted-foreground">A empresa pode mudar ou tirar o seu acesso a qualquer momento. Ela não vê sua senha.</p>
        </>
      )}
    </main>
  );
}

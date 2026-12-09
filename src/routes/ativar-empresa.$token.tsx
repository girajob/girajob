import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Building2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { CompanyLogo, Spinner } from "@/components/gj";
import { errMsg } from "@/lib/format";
import { clearOwnerInvite, saveOwnerInvite } from "@/lib/seller";

export const Route = createFileRoute("/ativar-empresa/$token")({
  ssr: false,
  head: () => ({ meta: [{ title: "Ativar empresa — GiraJob" }, { name: "robots", content: "noindex" }] }),
  component: Activate,
});

type Info = { company: string; logo_url: string | null; owner_name: string | null; seller: string | null; valid: boolean };

function Activate() {
  const { token } = Route.useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const info = useQuery({
    queryKey: ["owner-invite", token],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("owner_invite_info", { _token: token });
      if (error) throw error;
      return data as unknown as Info | null;
    },
  });
  const user = useQuery({ queryKey: ["auth-user"], queryFn: async () => (await supabase.auth.getUser()).data.user });

  async function accept() {
    setBusy(true);
    const { error } = await supabase.rpc("accept_owner_invite", { _token: token });
    setBusy(false);
    clearOwnerInvite();
    if (error) { toast.error(errMsg(error)); return; }
    await qc.invalidateQueries({ queryKey: ["me"] });
    toast.success("Empresa ativada! Confira os dados e publique a primeira vaga.");
    navigate({ to: "/contratante" });
  }

  if (info.isLoading || user.isLoading) return <div className="grid min-h-dvh place-items-center"><Spinner /></div>;
  const i = info.data;
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 p-6">
      {!i || !i.valid ? (
        <div className="space-y-3 text-center">
          <h1 className="font-display text-2xl font-extrabold">Este link não vale mais</h1>
          <p className="text-muted-foreground">Ele já foi usado ou passou de 30 dias. Peça um novo para quem cadastrou a sua empresa.</p>
          <Button asChild variant="outline"><Link to="/" onClick={clearOwnerInvite}>Ir para o GiraJob</Link></Button>
        </div>
      ) : (
        <>
          <div className="flex flex-col items-center gap-3 text-center">
            <CompanyLogo name={i.company} path={i.logo_url} size="lg" />
            <h1 className="font-display text-2xl font-extrabold">Ative a {i.company} na GiraJob</h1>
            <p className="text-muted-foreground">
              {i.owner_name ? `Olá, ${i.owner_name.split(" ")[0]}! ` : ""}{i.seller ? `${i.seller} já deixou` : "Já deixamos"} o cadastro da empresa pronto. Ao ativar, você vira o responsável: publica vagas, contrata e acompanha tudo pelo portal.
            </p>
          </div>
          {user.data ? (
            <Button variant="cta" size="lg" disabled={busy} onClick={() => void accept()}><Building2 /> {busy ? "Ativando…" : "Ativar minha empresa"}</Button>
          ) : (
            <div className="grid gap-2">
              <Button asChild variant="cta" size="lg"><Link to="/auth" search={{ mode: "signup" }} onClick={() => saveOwnerInvite(token)}>Criar minha conta</Link></Button>
              <Button asChild variant="outline" size="lg"><Link to="/auth" search={{ mode: "signin" }} onClick={() => saveOwnerInvite(token)}>Já tenho conta no GiraJob</Link></Button>
            </div>
          )}
          <p className="text-center text-xs text-muted-foreground">Use um e-mail que não seja de conta de profissional. O link vale uma vez.</p>
        </>
      )}
    </main>
  );
}

import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Briefcase } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Logo, Spinner } from "@/components/gj";
import { errMsg } from "@/lib/format";
import { clearSellerInvite, saveSellerInvite, termsText } from "@/lib/seller";

export const Route = createFileRoute("/convite-vendedor/$token")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Convite para vendedor — GiraJob" },
      { name: "robots", content: "noindex" },
      { name: "description", content: "Indique bares, restaurantes e produtoras e ganhe comissão." },
      { property: "og:title", content: "Convite para ser vendedor GiraJob" },
      { property: "og:description", content: "Indique bares, restaurantes e produtoras e ganhe comissão." },
      { property: "og:image", content: "https://girajob.com.br/og-vendedor.png" },
      { name: "twitter:image", content: "https://girajob.com.br/og-vendedor.png" },
    ],
  }),
  component: SellerInvite,
});

type Info = { name: string | null; pro_fee_pct: number | null; company_pct: number | null; months: number | null; valid: boolean };

function SellerInvite() {
  const { token } = Route.useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const info = useQuery({
    queryKey: ["seller-invite", token],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("seller_invite_info", { _token: token });
      if (error) throw error;
      return data as unknown as Info | null;
    },
  });
  const user = useQuery({ queryKey: ["auth-user"], queryFn: async () => (await supabase.auth.getUser()).data.user });

  async function accept() {
    setBusy(true);
    const { error } = await supabase.rpc("accept_seller_invite", { _token: token });
    setBusy(false);
    clearSellerInvite();
    if (error) { toast.error(errMsg(error)); return; }
    await qc.invalidateQueries({ queryKey: ["me"] });
    toast.success("Pronto! Agora complete os seus dados.");
    navigate({ to: "/vendedor/dados" });
  }

  if (info.isLoading || user.isLoading) return <div className="grid min-h-dvh place-items-center"><Spinner /></div>;
  const i = info.data;
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 p-6">
      <div className="flex justify-center"><Logo /></div>
      {!i || !i.valid ? (
        <div className="space-y-3 text-center">
          <h1 className="font-display text-2xl font-extrabold">Este convite não vale mais</h1>
          <p className="text-muted-foreground">Ele já foi usado ou passou de 7 dias. Peça um novo para a GiraJob.</p>
          <Button asChild variant="outline"><Link to="/" onClick={clearSellerInvite}>Ir para o GiraJob</Link></Button>
        </div>
      ) : (
        <>
          <div className="space-y-2 text-center">
            <h1 className="font-display text-2xl font-extrabold">{i.name ? `${i.name.split(" ")[0]}, seja` : "Seja"} vendedor GiraJob</h1>
            <p className="text-muted-foreground">Traga empresas e trabalhadores para a GiraJob e ganhe sobre o que eles movimentam.</p>
          </div>
          <ul className="space-y-2 rounded-2xl border bg-card p-4 text-sm">
            <li><strong>Trabalhadores:</strong> {termsText(Number(i.pro_fee_pct ?? 20), i.months, "da taxa que a GiraJob recebe de quem entrou pelo seu link")}.</li>
            <li><strong>Empresas:</strong> {termsText(Number(i.company_pct ?? 20), i.months, "da mensalidade das empresas que você cadastrou")}, quando os planos estiverem ativos.</li>
            <li className="text-muted-foreground">A comissão conta só sobre o que a GiraJob recebeu de verdade. O pagamento é por Pix.</li>
          </ul>
          {user.data ? (
            <Button variant="cta" size="lg" disabled={busy} onClick={() => void accept()}><Briefcase /> {busy ? "Entrando…" : "Aceitar e começar"}</Button>
          ) : (
            <div className="grid gap-2">
              <Button asChild variant="cta" size="lg"><Link to="/auth" search={{ mode: "signup" }} onClick={() => saveSellerInvite(token)}>Criar minha conta</Link></Button>
              <Button asChild variant="outline" size="lg"><Link to="/auth" search={{ mode: "signin" }} onClick={() => saveSellerInvite(token)}>Já tenho conta no GiraJob</Link></Button>
            </div>
          )}
        </>
      )}
    </main>
  );
}

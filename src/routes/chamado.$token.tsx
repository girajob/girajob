import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { rolePay } from "@/lib/pay-label";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { Building2, Clock, MapPin, Siren } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/gj";
import { brl, errMsg, fmtTime } from "@/lib/format";
import { savePendingCall } from "@/lib/share";

/** Public page of a substitute-call link sent by WhatsApp: no exact address, no names. */
export const Route = createFileRoute("/chamado/$token")({
  head: () => ({ meta: [{ title: "Chamado urgente — GiraJob" }, { name: "robots", content: "noindex" }] }),
  component: CallLink,
});

function CallLink() {
  const { token } = Route.useParams();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const info = useQuery({
    queryKey: ["call-link", token],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("substitute_link_info", { _token: token });
      if (error) throw error;
      return data?.[0] ?? null;
    },
    refetchInterval: 20_000,
  });
  const user = useQuery({ queryKey: ["auth-user"], queryFn: async () => (await supabase.auth.getUser()).data.user });

  async function want() {
    if (!user.data) { savePendingCall(token); navigate({ to: "/auth", search: { mode: "login" } as never }); return; }
    setBusy(true);
    const { data, error } = await supabase.rpc("join_substitute_link", { _token: token });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    navigate({ to: "/profissional/substituto/$id", params: { id: data } });
  }

  if (info.isLoading) return <Spinner />;
  const c = info.data;
  return (
    <main className="mx-auto max-w-xl space-y-5 p-5">
      <Link to="/" className="font-display text-xl font-extrabold text-primary">GiraJob</Link>
      {!c ? <p className="rounded-2xl bg-muted p-4 font-semibold">Este link não existe mais.</p> : (
        <>
          <h1 className="flex items-center gap-2 text-2xl font-extrabold"><Siren className="size-7 text-cta" /> {c.open ? "Precisamos de gente agora" : "Chamado encerrado"}</h1>
          <div className="space-y-3 rounded-2xl border bg-card p-5 shadow-card">
            <div className="flex items-start justify-between gap-3">
              <div><p className="text-lg font-bold leading-tight">{c.role_label}</p><p className="text-sm text-muted-foreground">{c.title}</p></div>
              <p className="shrink-0 text-right"><span className="block font-display text-xl font-extrabold leading-none">{rolePay(c.pay_amount).main}</span><span className="text-xs text-muted-foreground">{rolePay(c.pay_amount).sub}</span></p>
            </div>
            <div className="grid gap-2 text-sm">
              <span className="flex items-center gap-2"><Building2 className="size-4 text-primary" />{c.company_name}</span>
              <span className="flex items-center gap-2 font-bold"><Clock className="size-4 text-primary" />Chegar até {fmtTime(c.arrive_by)} · termina às {fmtTime(c.ends_at)}</span>
              <span className="flex items-center gap-2"><MapPin className="size-4 text-primary" />{c.city}/{c.state} · endereço depois de aceitar</span>
            </div>
            {c.open && <p className="text-sm font-semibold text-cta-ink">{c.spots_left} {c.spots_left === 1 ? "vaga" : "vagas"} · quem aceitar primeiro fica.</p>}
          </div>
          {c.open ? (
            <div className="space-y-2">
              <Button variant="cta" className="h-12 w-full text-base" disabled={busy || user.isLoading} onClick={() => void want()}>{busy ? "Abrindo…" : user.data ? "Quero esta vaga" : "Entrar para aceitar"}</Button>
              {!user.data && <p className="text-center text-xs text-muted-foreground">Precisa de cadastro aprovado na GiraJob. Ainda não tem? <Link to="/auth" search={{ mode: "signup" } as never} onClick={() => savePendingCall(token)} className="font-semibold text-primary underline">Criar conta</Link> (a aprovação não é na hora).</p>}
            </div>
          ) : <p className="rounded-2xl bg-muted p-4 text-sm font-semibold">As vagas deste chamado já foram preenchidas. Obrigado!</p>}
        </>
      )}
    </main>
  );
}

import { MascotPose } from "@/components/mascot-pose";
import { rolePay } from "@/lib/pay-label";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, Building2, Clock, MapPin, Siren } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { EmptyState, Spinner } from "@/components/gj";
import { brl, errMsg, fmtTime } from "@/lib/format";
import { answerText } from "@/lib/substitute";

export const Route = createFileRoute("/_authenticated/profissional/substituto/$id")({
  head: () => ({ meta: [{ title: "Chamado urgente — GiraJob" }, { name: "robots", content: "noindex" }] }),
  component: SubstituteCall,
});

function SubstituteCall() {
  const { id } = Route.useParams();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const q = useQuery({
    queryKey: ["substitute-call", id],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_substitute_call", { _call: id });
      if (error) throw error;
      return data?.[0] ?? null;
    },
    refetchInterval: 15_000,
  });

  async function answer(accept: boolean) {
    setBusy(true);
    const { data, error } = await supabase.rpc("answer_substitute_call", { _call: id, _accept: accept });
    setBusy(false);
    await qc.invalidateQueries();
    if (error) { toast.error(errMsg(error)); return; }
    const a = (data as unknown as { answer: string }).answer;
    if (a === "aceitou") { toast.success("A vaga é sua! Já está confirmada na sua agenda."); navigate({ to: "/profissional/agenda" }); }
    else if (a === "tarde") toast.info("Outra pessoa aceitou antes. Obrigado!");
    else toast.success("Tudo bem, avisamos a empresa.");
  }

  async function cannotGo() {
    setBusy(true);
    const { error } = await supabase.rpc("decline_direct_hire", { _call: id });
    setBusy(false);
    await qc.invalidateQueries();
    if (error) toast.error(errMsg(error)); else toast.success("Avisamos a empresa. Sem problema para você.");
  }

  if (q.isLoading) return <Spinner />;
  const c = q.data;
  if (!c) return <EmptyState icon={Siren} title="Chamado não encontrado" action={<Button asChild variant="outline"><Link to="/profissional">Início</Link></Button>} />;
  const done = answerText(c.my_answer);
  const directHire = c.my_answer === "contratado_direto";
  const open = c.open && !c.my_answer;
  return (
    <div className="mx-auto max-w-xl space-y-5">
      <Link to="/profissional" className="inline-flex items-center gap-1 text-sm font-semibold text-primary"><ArrowLeft className="size-4" /> Início</Link>
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-extrabold md:text-3xl">{directHire ? <MascotPose pose="pular" className="w-14" /> : <Siren className="size-7 text-cta" />} {directHire ? "Você foi contratado!" : "Chamado urgente"}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{open ? "O evento já começou e a empresa precisa de gente agora. Quem aceitar primeiro fica com a vaga." : "Este chamado já foi respondido ou encerrado."}</p>
      </div>
      <div className="space-y-3 rounded-2xl border bg-card p-5 shadow-card">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-lg font-bold leading-tight">{c.role_label}</p>
            <p className="text-sm text-muted-foreground">{c.title}</p>
          </div>
          <p className="shrink-0 text-right"><span className="block font-display text-xl font-extrabold leading-none">{rolePay(c.pay_amount).main}</span><span className="text-xs text-muted-foreground">{rolePay(c.pay_amount).sub}</span></p>
        </div>
        <div className="grid gap-2 text-sm">
          <span className="flex items-center gap-2"><Building2 className="size-4 shrink-0 text-primary" />{c.company_name}</span>
          <span className="flex items-center gap-2 font-bold"><Clock className="size-4 shrink-0 text-primary" />Chegue até {fmtTime(c.arrive_by)} · fica até {fmtTime(c.ends_at)}</span>
          <span className="flex items-center gap-2"><MapPin className="size-4 shrink-0 text-primary" />{[c.venue_name, `${c.city}/${c.state}`].filter(Boolean).join(" · ")}</span>
        </div>
        {c.note && <p className="rounded-xl bg-muted p-3 text-sm">“{c.note}”</p>}
        <p className="text-xs text-muted-foreground">Ao aceitar, você já fica confirmado. O endereço exato e o check-in aparecem na sua agenda.</p>
      </div>
      {directHire ? (
        <div className="space-y-3">
          <p className="rounded-2xl bg-cta-soft p-4 text-sm font-semibold text-cta-ink">Você estava na reserva e a empresa precisa de você agora. A vaga já é sua e está confirmada. Se não puder ir, avise aqui para chamarem outra pessoa.</p>
          <Button asChild variant="cta" className="h-12 w-full text-base"><Link to="/profissional/agenda">Estou indo · ver na agenda</Link></Button>
          <Button variant="ghost" className="w-full" disabled={busy} onClick={() => void cannotGo()}>{busy ? "Enviando…" : "Não posso ir"}</Button>
        </div>
      ) : open ? (
        <div className="space-y-3">
          <Button variant="cta" className="h-12 w-full text-base" disabled={busy} onClick={() => answer(true)}>{busy ? "Enviando…" : "Aceitar e ir agora"}</Button>
          <Button variant="ghost" className="w-full" disabled={busy} onClick={() => answer(false)}>Não posso desta vez</Button>
        </div>
      ) : (
        <div className="rounded-2xl bg-muted p-4 text-sm font-semibold">
          {done ?? "Esse chamado já foi preenchido ou encerrado pela empresa."}
          {c.my_answer === "aceitou" && <Button asChild className="mt-3 w-full"><Link to="/profissional/agenda">Ver na agenda</Link></Button>}
        </div>
      )}
    </div>
  );
}

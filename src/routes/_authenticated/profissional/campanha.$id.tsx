import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Megaphone, Share2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { EmptyState, Spinner } from "@/components/gj";
import { brl, fmtShift } from "@/lib/format";
import { INVITE_TEXT, inviteUrl, jobShareText, jobShareUrl, shareLink } from "@/lib/share";

/** A campaign sent by GiraJob: the message, the open jobs, and sharing with the worker's own referral link. */
export const Route = createFileRoute("/_authenticated/profissional/campanha/$id")({
  head: () => ({ meta: [{ title: "Vagas para divulgar — GiraJob" }, { name: "robots", content: "noindex" }] }),
  component: Campaign,
});

type C = { title: string; body: string; city: string; state: string; ref: string | null; jobs: { id: string; title: string; city: string; state: string; starts_at: string; pay: number }[] };

function Campaign() {
  const { id } = Route.useParams();
  const q = useQuery({
    queryKey: ["my-campaign", id],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_campaign", { _campaign: id });
      if (error) throw error;
      return data as unknown as C;
    },
  });
  if (q.isLoading) return <Spinner />;
  const c = q.data;
  if (!c) return <EmptyState icon={Megaphone} title="Campanha não encontrada" action={<Button asChild variant="outline"><Link to="/profissional">Início</Link></Button>} />;
  const origin = typeof window !== "undefined" ? window.location.origin : "https://girajob.com.br";
  const marked = () => void supabase.rpc("mark_campaign_shared", { _campaign: id });

  async function shareAll() {
    const lines = c!.jobs.slice(0, 5).map((j) => `• ${j.title} · ${fmtShift(j.starts_at, j.starts_at)} · ${brl(j.pay)}`).join("\n");
    const text = c!.jobs.length
      ? `Vagas na GiraJob em ${c!.city}:\n${lines}\nSe cadastra pelo meu link e se candidata:`
      : INVITE_TEXT;
    await shareLink(text, inviteUrl(origin, c!.ref ?? ""));
    marked();
  }

  return (
    <div className="mx-auto max-w-xl space-y-5">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-extrabold"><Megaphone className="size-7 text-cta" /> {c.title}</h1>
        <p className="mt-2 text-base">{c.body}</p>
      </div>
      <Button variant="cta" className="h-12 w-full text-base" onClick={() => void shareAll()}><Share2 /> Mandar no grupo do WhatsApp</Button>
      <p className="text-center text-xs text-muted-foreground">Vai com o seu link: quem se cadastrar por ele fica como sua indicação.</p>
      {c.jobs.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-lg font-extrabold">Vagas abertas em {c.city}</h2>
          <ul className="space-y-2">
            {c.jobs.map((j) => (
              <li key={j.id} className="rounded-2xl border bg-card p-4 shadow-card">
                <p className="font-bold">{j.title}</p>
                <p className="text-sm text-muted-foreground">{fmtShift(j.starts_at, j.starts_at)} · {j.city}/{j.state} · {brl(j.pay)}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button asChild size="sm"><Link to="/profissional/vagas/$id" params={{ id: j.id }}>Ver e me candidatar</Link></Button>
                  <Button size="sm" variant="outline" onClick={() => { void shareLink(jobShareText(j.title, j.city, fmtShift(j.starts_at, j.starts_at), brl(j.pay)), jobShareUrl(origin, j.id, c.ref)); marked(); }}><Share2 /> Divulgar esta</Button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

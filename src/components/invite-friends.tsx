import { useQuery } from "@tanstack/react-query";
import { Copy, Gift, Share2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { INVITE_TEXT, inviteUrl, shareLink } from "@/lib/share";

/** Worker profile: the personal invite link and who joined with it. */
export function InviteFriends() {
  const code = useQuery({
    queryKey: ["my-referral-code"],
    staleTime: Infinity,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_referral_code");
      if (error) throw error;
      return data as string;
    },
  });
  const people = useQuery({
    queryKey: ["my-referrals"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_referrals");
      if (error) throw error;
      return data ?? [];
    },
  });
  if (code.isError) return null;
  const url = code.data ? inviteUrl(window.location.origin, code.data) : "";
  const list = people.data ?? [];
  const worked = list.filter((p) => p.worked).length;
  return (
    <section aria-labelledby="convide-titulo" className="rounded-2xl border bg-card p-5 shadow-card">
      <h2 id="convide-titulo" className="flex items-center gap-2 text-lg font-extrabold"><Gift className="size-5 text-primary" /> Convide amigos</h2>
      <p className="mt-1 text-sm text-muted-foreground">Mande o seu link para quem também quer trabalhar em eventos. Quem entrar por ele fica registrado como indicação sua.</p>
      <div className="mt-3 flex flex-wrap gap-2">
        <Button variant="cta" disabled={!url} onClick={() => void shareLink(INVITE_TEXT, url)}><Share2 /> Convidar pelo WhatsApp</Button>
        <Button variant="outline" disabled={!url} onClick={async () => { try { await navigator.clipboard.writeText(url); toast.success("Link copiado"); } catch { toast.info(url); } }}><Copy /> Copiar link</Button>
      </div>
      {code.data && <p className="mt-2 text-xs text-muted-foreground">Seu código: <strong className="tracking-widest text-foreground">{code.data}</strong></p>}
      {!!list.length && (
        <div className="mt-4 border-t pt-3">
          <p className="text-sm font-semibold">{list.length} {list.length === 1 ? "pessoa entrou" : "pessoas entraram"} pelo seu link{worked ? ` · ${worked} já ${worked === 1 ? "trabalhou" : "trabalharam"}` : ""}</p>
          <p className="mt-1 text-sm text-muted-foreground">{list.slice(0, 12).map((p) => p.first_name).join(", ")}{list.length > 12 ? "…" : ""}</p>
        </div>
      )}
    </section>
  );
}

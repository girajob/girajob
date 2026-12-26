import { createFileRoute, Link } from "@tanstack/react-router";
import { CalendarCheck, ChevronRight, LogOut, MapPin, Pencil, ShieldCheck, Wallet, ShieldAlert, ScanLine , LifeBuoy, Sparkles, ScanFace, MessageSquare } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { PageHeader, Spinner, StatusPill } from "@/components/gj";
import { NoticeSettings } from "@/components/notices";
import { InviteFriends } from "@/components/invite-friends";
import { MyRewards } from "@/components/my-rewards";
import { CpfCard } from "@/components/cpf-card";
import { useSignOut } from "@/components/shell";
import { useMe } from "@/lib/session";
import { useMediaUrl } from "@/lib/media";
import { PROFILE_STATUS_LABEL } from "@/lib/jobs";

export const Route = createFileRoute("/_authenticated/profissional/perfil")({
  head: () => ({ meta: [{ title: "Meu perfil — GiraJob" }] }),
  component: Profile,
});

function Profile() {
  const { data: me } = useMe();
  const signOut = useSignOut();
  const avatar = useMediaUrl(me?.profile?.avatar_url);
  const p = me?.profile;
  // "Entrada pelo rosto" only while some company uses it, or to delete a face already registered.
  const face = useQuery({
    queryKey: ["face-entry-offer"],
    queryFn: async () => {
      const [{ data: on }, { data: mine }] = await Promise.all([supabase.rpc("face_entry_available"), supabase.rpc("my_face_status")]);
      return on === true || !!mine?.[0]?.registered;
    },
  });
  if (!p) return <Spinner />;
  return (
    <div className="max-w-xl">
      <PageHeader title="Meu perfil" />
      <div className="rounded-2xl border bg-card p-5 shadow-card">
        <div className="flex items-center gap-4">
          <div className="grid size-20 place-items-center overflow-hidden rounded-2xl bg-primary-soft font-display text-2xl font-extrabold text-primary">
            {avatar ? <img src={avatar} alt="" className="size-full object-cover" /> : (p.full_name ?? "?").charAt(0)}
          </div>
          <div>
            <div className="text-xl font-bold">{p.full_name}</div>
            <div className="flex items-center gap-1 text-sm text-muted-foreground"><MapPin className="size-3.5" />{p.city ?? "—"}{p.state ? `/${p.state}` : ""}</div>
            <div className="mt-1"><StatusPill status={p.status} label={PROFILE_STATUS_LABEL[p.status]} /></div>
          </div>
        </div>
        {p.bio && <p className="mt-4 text-sm">{p.bio}</p>}
        {!!p.skills.length && <div className="mt-3 flex flex-wrap gap-1">{p.skills.map((s) => <span key={s} className="rounded-full bg-muted px-2 py-0.5 text-xs font-semibold">{s}</span>)}</div>}
      </div>
      <nav aria-label="Mais do seu perfil" className="mt-4 divide-y rounded-2xl border bg-card shadow-card">
        {[
          { to: "/profissional/ganhos", icon: Wallet, label: "Meus ganhos", hint: "Horas, valores e pagamentos do mês" },
          ...(face.data ? [{ to: "/profissional/rosto", icon: ScanFace, label: "Entrada pelo rosto", hint: "Cadastre o rosto e entre sem mostrar o celular" }] : []),
          { to: "/profissional/disponibilidade", icon: CalendarCheck, label: "Minha disponibilidade", hint: "Dias livres e até onde você vai" },
          { to: "/profissional/recados", icon: MessageSquare, label: "Recados", hint: "Mensagens das empresas nos seus eventos (até 24 h depois do fim)" },
          { to: "/profissional/ocorrencias", icon: ShieldAlert, label: "Ocorrências e elogios", hint: "O que foi registrado nos seus eventos" },
          { to: "/profissional/como-funciona", icon: Sparkles, label: "Como funciona", hint: "Da candidatura ao pagamento, passo a passo" },
          { to: "/profissional/ajuda", icon: LifeBuoy, label: "Fale com a GiraJob", hint: "Dúvidas, pagar pendência, ser vendedor" },
          { to: "/profissional/termos", icon: ShieldCheck, label: "Termos e privacidade", hint: "O que você aceitou" },
          ...(me?.memberships?.length ? [{ to: "/portaria", icon: ScanLine, label: "Portaria das empresas", hint: `Você faz parte da equipe de ${me.memberships.map((m) => m.company).join(", ")}` }] : []),
        ].map((l) => (
          <Link key={l.to} to={l.to as never} className="flex items-center gap-3 p-4 hover:bg-muted/50">
            <span className="grid size-10 place-items-center rounded-xl bg-primary-soft text-primary"><l.icon className="size-5" /></span>
            <span className="min-w-0 flex-1"><span className="block font-semibold">{l.label}</span><span className="block text-sm text-muted-foreground">{l.hint}</span></span>
            <ChevronRight className="size-4 text-muted-foreground" />
          </Link>
        ))}
      </nav>
      <div className="mt-4"><MyRewards /></div>
      <div className="mt-4"><InviteFriends /></div>
      <div className="mt-4"><CpfCard /></div>
      <div className="mt-4"><NoticeSettings audience="pro" /></div>
      <div className="mt-4 flex gap-3">
        <Button asChild variant="outline"><Link to="/profissional/cadastro"><Pencil /> Editar cadastro</Link></Button>
        <Button variant="ghost" onClick={signOut}><LogOut /> Sair</Button>
      </div>
      <p className="mt-6 text-center text-xs"><Link to="/excluir-conta" className="text-muted-foreground underline">Excluir minha conta</Link></p>
    </div>
  );
}

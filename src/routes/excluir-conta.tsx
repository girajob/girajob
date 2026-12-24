import { useEffect, useState } from "react";
import { DELETE_REASONS, type DeleteReason } from "@/lib/account-deletion";
import { cn } from "@/lib/utils";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { deleteMyAccount } from "@/lib/account.functions";
import { errMsg } from "@/lib/format";

/** Public page (the stores ask for a deletion link): signed in, the person deletes the account here; signed out, how to. */
export const Route = createFileRoute("/excluir-conta")({
  head: () => ({ meta: [
    { title: "Excluir minha conta — GiraJob" },
    { name: "description", content: "Como excluir a sua conta da GiraJob e o que acontece com os seus dados." },
  ] }),
  component: DeleteAccountPage,
});

const ERASED = [
  "Nome, telefone, CPF, data de nascimento, endereço e chave Pix",
  "Selfie, foto do documento e cadastro do rosto",
  "Disponibilidade, candidaturas abertas, lugares na reserva e avisos",
  "O seu login: o e-mail fica livre para um cadastro novo",
];
const KEPT = [
  "Pagamentos, presença e eventos trabalhados, sem o seu nome, porque a lei manda guardar",
  "Avaliações e ocorrências já registradas, também sem o seu nome",
];

function DeleteAccountPage() {
  const navigate = useNavigate();
  const [uid, setUid] = useState<string | null | undefined>(undefined);
  const [confirm, setConfirm] = useState("");
  const [reason, setReason] = useState("");
  const [code, setCode] = useState<DeleteReason | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { void supabase.auth.getSession().then(({ data }) => setUid(data.session?.user.id ?? null)); }, []);

  const check = useQuery({
    queryKey: ["account-deletion-check", uid],
    enabled: !!uid,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_account_deletion_check");
      if (error) throw error;
      return data as unknown as { blockers: { kind: string; text: string }[] };
    },
  });
  const blockers = check.data?.blockers ?? [];

  async function remove() {
    setBusy(true);
    try {
      const r = await deleteMyAccount({ data: { reason, ...(code ? { reasonCode: code } : {}) } });
      if (!r.ok) { toast.error(r.message); void check.refetch(); return; }
      await supabase.auth.signOut();
      toast.success("Sua conta foi excluída.");
      void navigate({ to: "/" });
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  }

  return (
    <main className="mx-auto max-w-2xl space-y-6 p-5 pb-16">
      <Link to="/" className="inline-flex items-center gap-1 text-sm font-semibold text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> GiraJob</Link>
      <header>
        <h1 className="font-display text-3xl font-extrabold">Excluir minha conta</h1>
        <p className="mt-1 text-sm text-muted-foreground">A exclusão é definitiva e não pode ser desfeita.</p>
      </header>

      <section className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-2xl border bg-card p-4">
          <h2 className="font-bold">O que é apagado</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">{ERASED.map((t) => <li key={t}>{t}</li>)}</ul>
        </div>
        <div className="rounded-2xl border bg-card p-4">
          <h2 className="font-bold">O que fica guardado</h2>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">{KEPT.map((t) => <li key={t}>{t}</li>)}</ul>
        </div>
      </section>

      {uid === undefined ? <Loader2 className="size-5 animate-spin text-muted-foreground" />
        : uid === null ? (
          <div className="space-y-3 rounded-2xl border bg-card p-4 text-sm">
            <p>Para excluir a sua conta, entre com o e-mail ou a conta Google que você usa na GiraJob e abra Ajuda › Excluir minha conta (ou volte a esta página).</p>
            <Button asChild><Link to="/auth">Entrar</Link></Button>
            <p className="text-muted-foreground">Sem acesso à conta? Escreva para a GiraJob pelo WhatsApp de atendimento informando o e-mail do cadastro.</p>
          </div>
        ) : check.isLoading ? <Loader2 className="size-5 animate-spin text-muted-foreground" />
        : blockers.length ? (
          <div className="space-y-2 rounded-2xl border border-warning/40 bg-warning/10 p-4 text-sm">
            <p className="font-bold">Antes de excluir, resolva:</p>
            <ul className="list-disc space-y-1 pl-5">{blockers.map((b) => <li key={b.kind}>{b.text}</li>)}</ul>
          </div>
        ) : (
          <div className="space-y-3 rounded-2xl border border-destructive/40 bg-card p-4 text-sm">
            <fieldset>
              <legend className="font-semibold">Por que você está saindo? <span className="font-normal text-muted-foreground">(opcional)</span></legend>
              <p className="text-xs text-muted-foreground">Sua resposta ajuda a melhorar a GiraJob. Ela fica guardada sem o seu nome.</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {DELETE_REASONS.map((r) => (
                  <button key={r.code} type="button" aria-pressed={code === r.code} onClick={() => setCode(code === r.code ? null : r.code)}
                    className={cn("rounded-full border px-3 py-1.5 text-left text-sm font-semibold", code === r.code ? "border-primary bg-primary text-primary-foreground" : "bg-card")}>
                    {r.label}
                  </button>
                ))}
              </div>
            </fieldset>
            <label className="block font-semibold">Quer contar mais? <span className="font-normal text-muted-foreground">(opcional)</span>
              <Textarea className="mt-1" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
            </label>
            <label className="block font-semibold">Para confirmar, digite EXCLUIR
              <Input className="mt-1" value={confirm} onChange={(e) => setConfirm(e.target.value)} autoComplete="off" />
            </label>
            <Button variant="destructive" disabled={busy || confirm.trim().toUpperCase() !== "EXCLUIR"} onClick={() => void remove()}>
              {busy ? <Loader2 className="animate-spin" /> : <Trash2 />} Excluir minha conta
            </Button>
          </div>
        )}
      <p className="border-t pt-4 text-sm"><Link to="/privacidade" className="font-semibold text-primary underline">Política de privacidade</Link></p>
    </main>
  );
}

import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ShieldCheck } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { PageHeader, Spinner } from "@/components/gj";
import { CONSENT_ITEMS, latestConsents, missingRequired, myConsentsQuery, TERMS_VERSION, type ConsentItem } from "@/lib/consents";
import { errMsg } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/profissional/termos")({
  head: () => ({ meta: [{ title: "Termos e privacidade — GiraJob" }] }),
  component: Terms,
});

function Terms() {
  const q = useQuery(myConsentsQuery);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const firstTime = !!q.data && missingRequired(q.data).length > 0;

  useEffect(() => {
    if (!q.data) return;
    const latest = latestConsents(q.data);
    setChecked(Object.fromEntries(CONSENT_ITEMS.map((c) => {
      const r = latest.get(c.item);
      return [c.item, !!r?.accepted && (!c.required || r.version === TERMS_VERSION)];
    })));
  }, [q.data]);

  if (q.isLoading) return <Spinner />;
  const requiredOk = CONSENT_ITEMS.filter((c) => c.required).every((c) => checked[c.item]);

  async function save() {
    if (!requiredOk || busy) return;
    const latest = latestConsents(q.data ?? []);
    // Only items whose answer changed (or whose version is old) get a new row.
    const rows = CONSENT_ITEMS.filter((c) => {
      const r = latest.get(c.item);
      return !r || r.accepted !== !!checked[c.item] || r.version !== TERMS_VERSION;
    }).map((c) => ({ item: c.item as ConsentItem, version: TERMS_VERSION, accepted: !!checked[c.item] }));
    setBusy(true);
    const { error } = rows.length ? await supabase.from("consents").insert(rows) : { error: null };
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    await qc.invalidateQueries({ queryKey: ["my-consents"] });
    toast.success(firstTime ? "Tudo certo, bem-vindo ao GiraJob!" : "Escolhas salvas");
    if (firstTime) navigate({ to: "/profissional" });
  }

  return (
    <div className="max-w-xl space-y-5">
      <PageHeader title={firstTime ? "Antes de começar" : "Termos e privacidade"}
        subtitle={firstTime ? "Confirme os itens obrigatórios para usar o GiraJob." : "Veja o que você aceitou e mude os itens opcionais quando quiser."} />
      <section className="space-y-1 rounded-2xl border bg-card p-2 shadow-card">
        {CONSENT_ITEMS.map((c) => (
          <label key={c.item} className="flex cursor-pointer items-start gap-3 rounded-xl p-3 hover:bg-muted/50">
            <Checkbox className="mt-0.5" checked={!!checked[c.item]} onCheckedChange={(v) => setChecked({ ...checked, [c.item]: v === true })} />
            <span className="text-sm">
              <span className="font-semibold">{c.label}</span>
              <span className="ml-1.5 text-xs text-muted-foreground">{c.required ? "obrigatório" : "opcional"}</span>
            </span>
          </label>
        ))}
      </section>
      <Link to="/termos" target="_blank" className="block text-sm font-semibold text-primary underline">Ler os termos de uso completos</Link>
      <Link to="/privacidade" target="_blank" className="block text-sm font-semibold text-primary underline">Ler a política de privacidade</Link>
      <p className="flex items-start gap-2 text-xs text-muted-foreground">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary" />
        Guardamos a data de cada escolha. Seus documentos, CPF e chave Pix só aparecem para quem precisa deles: a empresa que contratou você e a equipe GiraJob.
      </p>
      <Button variant="cta" size="lg" className="w-full" disabled={!requiredOk || busy} onClick={save}>
        {busy ? "Salvando…" : firstTime ? "Aceitar e continuar" : "Salvar escolhas"}
      </Button>
    </div>
  );
}

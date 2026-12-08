import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { IdCard } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/gj";
import { useMe } from "@/lib/session";
import { cpfDigits, formatCpf, isValidCpf } from "@/lib/cpf";
import { errMsg } from "@/lib/format";

/** The professional's own CPF. On the home screen it only shows while the CPF is missing. */
export function CpfCard({ onlyWhenMissing = false }: { onlyWhenMissing?: boolean }) {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const saved = me?.profile?.cpf ?? null;
  const [value, setValue] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!me?.profile || (onlyWhenMissing && (saved || me.profile.status === "incomplete"))) return null;
  const shown = value ?? (saved ? formatCpf(saved) : "");
  const digits = cpfDigits(shown);
  const changed = digits !== (saved ?? "");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!isValidCpf(digits)) { toast.error("CPF inválido. Confira os números."); return; }
    setBusy(true);
    const { error } = await supabase.from("profiles").update({ cpf: digits }).eq("id", me!.user.id);
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success("CPF salvo");
    setValue(null);
    await qc.invalidateQueries({ queryKey: ["me"] });
  }

  return (
    <form onSubmit={save} className="rounded-2xl border bg-card p-5 shadow-card">
      <h2 className="flex items-center gap-2 font-extrabold"><IdCard className="size-5 text-primary" /> {saved ? "Seu CPF" : "Informe seu CPF para entrar nas listas de presença"}</h2>
      <p className="mt-1 text-sm text-muted-foreground">Usado só na lista de presença dos eventos em que você for contratado. Não aparece no seu perfil nem para quem vê suas candidaturas.</p>
      <div className="mt-3 flex flex-wrap items-end gap-3">
        <Field label="CPF">
          <Input value={shown} onChange={(e) => setValue(formatCpf(e.target.value))} inputMode="numeric" autoComplete="off" placeholder="000.000.000-00" maxLength={14} className="w-44" />
        </Field>
        <Button variant="cta" disabled={busy || !changed || digits.length !== 11}>{busy ? "Salvando…" : "Salvar CPF"}</Button>
      </div>
    </form>
  );
}

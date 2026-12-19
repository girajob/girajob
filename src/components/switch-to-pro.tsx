import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { UserCog } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { errMsg } from "@/lib/format";

type Check = { can: boolean; reasons: string[]; company_name: string | null; drafts: number };

/** Admin: a "contratante" account made by mistake becomes a professional one (0213). */
export function SwitchToProButton({ userId, companyId, name, onDone }: { userId?: string; companyId?: string; name: string | null; onDone?: () => void }) {
  const [open, setOpen] = useState(false);
  const [check, setCheck] = useState<Check | null>(null);
  const [busy, setBusy] = useState(false);
  const [user, setUser] = useState<string | null>(userId ?? null);
  const qc = useQueryClient();

  async function start() {
    setOpen(true);
    setCheck(null);
    let id = user;
    if (!id && companyId) {
      const { data, error } = await supabase.rpc("admin_company_owner", { _company: companyId });
      if (error || !data) { toast.error(error ? errMsg(error) : "Esta empresa não tem dono para mudar."); setOpen(false); return; }
      id = data as string;
      setUser(id);
    }
    if (!id) { setOpen(false); return; }
    const { data, error } = await supabase.rpc("admin_account_switch_check", { _user: id });
    if (error) { toast.error(errMsg(error)); setOpen(false); return; }
    setCheck(data as unknown as Check);
  }
  async function confirm() {
    setBusy(true);
    if (!user) return;
    const { error } = await supabase.rpc("admin_switch_to_professional", { _user: user });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(`${(name ?? "A conta").split(" ")[0]} agora é profissional e foi avisado(a)`);
    setOpen(false);
    void qc.invalidateQueries({ queryKey: ["admin-users"] });
    void qc.invalidateQueries({ queryKey: ["admin-companies-review"] });
    onDone?.();
  }

  return (
    <>
      <Button size="sm" variant="outline" onClick={() => void start()}><UserCog /> Mudar para profissional</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Mudar {name ?? "esta conta"} para profissional?</DialogTitle>
            <DialogDescription>A pessoa continua com o mesmo e-mail e senha, perde o acesso de empresa e é levada ao cadastro de profissional.</DialogDescription>
          </DialogHeader>
          {!check ? <p className="text-sm text-muted-foreground">Conferindo a conta…</p> : check.can ? (
            <div className="space-y-2 text-sm">
              {check.company_name
                ? <p>A empresa <b>{check.company_name}</b> será apagada{check.drafts ? `, com ${check.drafts} ${check.drafts === 1 ? "rascunho" : "rascunhos"} de vaga` : ""}. Ela não tem vaga publicada, cobrança nem equipe.</p>
                : <p>Esta conta ainda não cadastrou empresa.</p>}
              <p className="text-muted-foreground">A pessoa recebe o aviso: “Ajustamos sua conta para profissional”.</p>
            </div>
          ) : (
            <div className="space-y-2 text-sm">
              <p className="font-semibold text-destructive">Não dá para mudar esta conta:</p>
              <ul className="list-disc space-y-1 pl-5">{check.reasons.map((r) => <li key={r}>{r}</li>)}</ul>
            </div>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)}>Voltar</Button>
            {check?.can && <Button variant="cta" disabled={busy} onClick={() => void confirm()}>Mudar para profissional</Button>}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Company sign-up that looks like a worker's: no CNPJ (CPF or nothing) and no job yet. */
export function looksLikeWorker(document: string | null | undefined, jobs: number): boolean {
  const digits = (document ?? "").replace(/\D/g, "");
  return digits.length !== 14 && jobs === 0;
}

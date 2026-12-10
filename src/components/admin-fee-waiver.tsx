import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BadgePercent } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { errMsg, fmtDate } from "@/lib/format";

type Waiver = { company_id: string; until: string | null; note: string | null; set_at: string };

export function useFeeWaivers() {
  return useQuery({
    queryKey: ["admin-fee-waivers"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_fee_waivers");
      if (error) throw error;
      return new Map(((data ?? []) as Waiver[]).map((w) => [w.company_id, w]));
    },
  });
}

/** Admin: "Não cobrar a taxa dos trabalhadores" for one company, with an optional last event date. */
export function FeeWaiverButton({ companyId, companyName, waiver }: { companyId: string; companyName: string; waiver: Waiver | undefined }) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [until, setUntil] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const expired = !!waiver?.until && waiver.until < new Date().toISOString().slice(0, 10);

  async function save(on: boolean) {
    setBusy(true);
    const args: { _company: string; _on: boolean; _until?: string; _note?: string } = { _company: companyId, _on: on };
    if (on && until) args._until = until;
    if (on && note.trim()) args._note = note.trim();
    const { data, error } = await supabase.rpc("admin_set_fee_waiver", args);
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(on ? `Sem taxa para os trabalhadores de ${companyName}${data ? ` · ${data} pagamento(s) em aberto ficaram sem taxa` : ""}` : `Taxa volta a ser cobrada nos eventos de ${companyName}`);
    setOpen(false);
    void qc.invalidateQueries({ queryKey: ["admin-fee-waivers"] });
  }

  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)} className={waiver && !expired ? "border-success text-success" : ""}>
        <BadgePercent className="size-4" />
        {waiver && !expired ? `Sem taxa${waiver.until ? ` até ${fmtDate(waiver.until)}` : ""}` : "Taxa dos trabalhadores: cobrada"}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Taxa dos trabalhadores · {companyName}</DialogTitle>
            <DialogDescription>
              Sem taxa, quem trabalhar nos eventos desta empresa recebe a diária inteira e não fica com taxa em aberto. Vale para os eventos até a data final (ou sem fim) e para os pagamentos ainda não acertados.
            </DialogDescription>
          </DialogHeader>
          {waiver && !expired && <p className="rounded-xl bg-success-soft p-3 text-sm font-semibold text-success">Liberada desde {fmtDate(waiver.set_at)}{waiver.until ? `, até ${fmtDate(waiver.until)}` : ", sem data para acabar"}{waiver.note ? ` · ${waiver.note}` : ""}.</p>}
          <div className="grid gap-3">
            <label className="text-sm font-semibold">Último dia de evento sem taxa <span className="font-normal text-muted-foreground">(opcional)</span>
              <Input type="date" value={until} onChange={(e) => setUntil(e.target.value)} className="mt-1" />
            </label>
            <label className="text-sm font-semibold">Motivo <span className="font-normal text-muted-foreground">(opcional)</span>
              <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} placeholder="Ex.: lançamento" className="mt-1" />
            </label>
          </div>
          <DialogFooter className="gap-2">
            {waiver && <Button variant="ghost" disabled={busy} onClick={() => void save(false)}>Voltar a cobrar</Button>}
            <Button variant="cta" disabled={busy} onClick={() => void save(true)}>{waiver ? "Atualizar" : "Não cobrar a taxa"}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

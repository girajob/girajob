import { useState } from "react";
import { Minus, Plus, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { brl, errMsg } from "@/lib/format";
import { clampExtra, EXTRA_MAX, EXTRA_MIN, expandDoneMessage, expansionPreview, parseExpandResult } from "@/lib/expand";

type Role = { id: string; label: string; positions: number; pay_amount: number; category_id: string | null };

/** Company dialog: add spots to one role of a live event, call the reserve first and notify nearby professionals. */
export function ExpandRoleDialog({ roles, filled, defaultRoleId, onDone }: {
  roles: Role[]; filled: Record<string, number>; defaultRoleId?: string | undefined; onDone: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [roleId, setRoleId] = useState("");
  const [extra, setExtra] = useState(1);
  const [askReferral, setAskReferral] = useState(false);
  const [busy, setBusy] = useState(false);
  const role = roles.find((r) => r.id === roleId) ?? roles.find((r) => r.id === defaultRoleId) ?? roles[0];
  if (!role) return null;
  const preview = expansionPreview(role, extra);
  const occupancy = (r: Role) => (filled[r.id] === undefined ? `${r.positions} vagas` : `${filled[r.id]} de ${r.positions} preenchidas`);

  async function submit() {
    if (!role || busy) return;
    setBusy(true);
    try {
      const { data, error } = await supabase.rpc("expand_job_role", { _job_role: role.id, _extra: preview.extra, _ask_referral: askReferral });
      if (error) throw error;
      toast.success(expandDoneMessage(parseExpandResult(data)), { duration: 8000 });
      setOpen(false); setExtra(1); setAskReferral(false);
    } catch (error) { toast.error(errMsg(error)); }
    finally { setBusy(false); onDone(); }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!busy) setOpen(next); }}>
      <DialogTrigger asChild><Button variant="cta"><UserPlus /> Ampliar vagas</Button></DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Ampliar vagas</DialogTitle>
          <DialogDescription>
            Primeiro chamamos a sua lista de reserva. As vagas que sobrarem são avisadas a quem trabalha com esse cargo perto do evento e ainda não está nele.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="ampliar-cargo">Cargo</Label>
            <Select value={role.id} onValueChange={setRoleId}>
              <SelectTrigger id="ampliar-cargo" className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                {roles.map((r) => <SelectItem key={r.id} value={r.id}>{r.label} · {occupancy(r)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <span id="ampliar-quantas" className="text-sm font-medium">Quantas a mais</span>
            <div role="group" aria-labelledby="ampliar-quantas" className="flex items-center gap-3">
              <Button type="button" size="icon" variant="outline" aria-label="Uma vaga a menos" disabled={preview.extra <= EXTRA_MIN} onClick={() => setExtra(clampExtra(preview.extra - 1))}><Minus /></Button>
              <output aria-live="polite" className="w-12 text-center font-display text-2xl font-extrabold tabular-nums">{preview.extra}</output>
              <Button type="button" size="icon" variant="outline" aria-label="Uma vaga a mais" disabled={preview.extra >= EXTRA_MAX} onClick={() => setExtra(clampExtra(preview.extra + 1))}><Plus /></Button>
            </div>
          </div>
          <dl className="grid grid-cols-2 gap-3 rounded-2xl bg-muted p-4 text-sm">
            <div><dt className="text-muted-foreground">Novo total</dt><dd className="text-lg font-extrabold">{preview.newTotal} vagas</dd></div>
            <div><dt className="text-muted-foreground">Custo extra estimado</dt><dd className="text-lg font-extrabold">{brl(preview.extraCost)}</dd></div>
          </dl>
          <div className="flex items-start gap-2">
            <Checkbox id="ampliar-indicacao" checked={askReferral} onCheckedChange={(v) => setAskReferral(v === true)} className="mt-0.5" />
            <Label htmlFor="ampliar-indicacao" className="leading-snug">Pedir indicação a quem já está no evento</Label>
          </div>
          {!role.category_id && (
            <p className="text-sm text-muted-foreground">Este cargo não tem uma função escolhida, então só a lista de reserva será chamada. Escolha a função do cargo em Editar para avisar outros profissionais.</p>
          )}
        </div>
        <DialogFooter>
          <Button variant="ghost" disabled={busy} onClick={() => setOpen(false)}>Cancelar</Button>
          <Button variant="cta" disabled={busy} onClick={() => void submit()}>{busy ? "Ampliando…" : "Ampliar e avisar"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

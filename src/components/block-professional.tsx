import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Ban } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { errMsg, fmtDate } from "@/lib/format";

/** "Não trabalhar mais com esta pessoa": the company's jobs disappear for her; she is not told. */
export function BlockProfessionalDialog({ companyId, professionalId, name, onClose }: { companyId: string; professionalId: string; name: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [reason, setReason] = useState("");
  const m = useMutation({
    mutationFn: async () => {
      const { data, error } = await supabase.rpc("block_professional", { _company: companyId, _pro: professionalId, ...(reason.trim() ? { _reason: reason.trim() } : {}) });
      if (error) throw error;
      return data as unknown as { refused: number; upcoming: number };
    },
    onSuccess: (r) => {
      toast.success(`${name.split(" ")[0]} não verá mais as suas vagas`, {
        description: r.upcoming ? `Atenção: ela ainda está contratada em ${r.upcoming} ${r.upcoming === 1 ? "evento futuro" : "eventos futuros"} seu. Se não quiser, cancele na página da vaga.` : undefined,
        duration: r.upcoming ? 12_000 : 4_000,
      });
      void qc.invalidateQueries();
      onClose();
    },
    onError: (e) => toast.error(errMsg(e)),
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Não trabalhar mais com {name.split(" ")[0]}?</DialogTitle>
          <DialogDescription>
            As vagas da sua empresa deixam de aparecer para essa pessoa e ela não consegue se candidatar nem recebe convites. Ela não é avisada. Você pode desfazer em Minha equipe.
          </DialogDescription>
        </DialogHeader>
        <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={500} placeholder="Motivo (opcional, só a sua empresa e a GiraJob veem)" />
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>Cancelar</Button>
          <Button variant="destructive" disabled={m.isPending} onClick={() => m.mutate()}><Ban /> Não trabalhar mais</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** List of blocked people with "desbloquear", for Minha equipe. */
export function BlockedProfessionals({ companyId }: { companyId: string }) {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["company-blocked", companyId],
    enabled: !!companyId,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("company_blocked_list", { _company: companyId });
      if (error) throw error;
      return data ?? [];
    },
  });
  async function unblock(pro: string) {
    const { error } = await supabase.rpc("unblock_professional", { _company: companyId, _pro: pro });
    if (error) { toast.error(errMsg(error)); return; }
    toast.success("Desbloqueado. A pessoa volta a ver as suas vagas.");
    void qc.invalidateQueries({ queryKey: ["company-blocked", companyId] });
  }
  if (q.isLoading || q.isError || !q.data?.length) return null;
  return (
    <section aria-labelledby="bloqueados-titulo" className="rounded-2xl border bg-card p-4 shadow-card">
      <h2 id="bloqueados-titulo" className="flex items-center gap-2 font-extrabold"><Ban className="size-4 text-destructive" /> Não trabalhar mais</h2>
      <p className="mb-2 text-sm text-muted-foreground">Essas pessoas não veem as suas vagas.</p>
      <ul className="divide-y">
        {q.data.map((b) => (
          <li key={b.professional_id} className="flex flex-wrap items-center gap-3 py-2.5">
            <span className="min-w-0 flex-1">
              <span className="block font-semibold">{b.full_name ?? "Profissional"}</span>
              <span className="block text-xs text-muted-foreground">desde {fmtDate(b.created_at)}{b.reason ? ` · ${b.reason}` : ""}</span>
            </span>
            <Button size="sm" variant="outline" onClick={() => void unblock(b.professional_id)}>Desbloquear</Button>
          </li>
        ))}
      </ul>
    </section>
  );
}

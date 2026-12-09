import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { errMsg } from "@/lib/format";
import { ago } from "@/lib/admin-home";

type Req = { id: string; name: string; company_name: string; job_title: string | null; created_at: string };

/** Top of Funções: functions companies asked for. Approve (name editable) or refuse with a reason. */
export function AdminCategoryRequests() {
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["admin-category-requests"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_category_requests", { _status: "pendente" });
      if (error) throw error;
      return data as Req[];
    },
  });
  const rows = q.data ?? [];
  if (q.isLoading || !rows.length) return null;
  return (
    <section className="mb-6 space-y-3 rounded-2xl border-2 border-warning bg-warning-soft/50 p-4">
      <h2 className="font-bold">Pedidos de função ({rows.length})</h2>
      <ul className="space-y-3">
        {rows.map((r) => <RequestRow key={r.id} r={r} onDone={() => {
          qc.invalidateQueries({ queryKey: ["admin-category-requests"] });
          qc.invalidateQueries({ queryKey: ["categories"] });
        }} />)}
      </ul>
    </section>
  );
}

function RequestRow({ r, onDone }: { r: Req; onDone: () => void }) {
  const [name, setName] = useState(r.name);
  const [refusing, setRefusing] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  async function decide(approve: boolean) {
    setBusy(true);
    const { error } = await supabase.rpc("decide_category_request", { _request: r.id, _approve: approve, ...(approve ? { _name: name } : { _reason: reason }) });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(approve ? `Função ${name.trim()} liberada. A empresa foi avisada.` : "Pedido recusado. A empresa foi avisada.");
    onDone();
  }
  return (
    <li className="space-y-2 rounded-xl bg-card p-3 shadow-card">
      <div className="text-sm text-muted-foreground">{r.company_name}{r.job_title ? ` · ${r.job_title}` : ""} · {ago(r.created_at)}</div>
      <div className="flex flex-wrap items-center gap-2">
        <Input aria-label="Nome da função" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} className="h-9 max-w-64 font-semibold" />
        <Button size="sm" disabled={busy || name.trim().length < 3} onClick={() => void decide(true)}>Aprovar</Button>
        {!refusing && <Button size="sm" variant="outline" disabled={busy} onClick={() => setRefusing(true)}>Recusar</Button>}
      </div>
      {refusing && (
        <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); void decide(false); }}>
          <Input aria-label="Motivo da recusa" placeholder="Motivo (a empresa vai ler)" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} className="h-9 flex-1" />
          <Button size="sm" variant="destructive" disabled={busy || reason.trim().length < 3}>Recusar pedido</Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setRefusing(false)}>Cancelar</Button>
        </form>
      )}
    </li>
  );
}

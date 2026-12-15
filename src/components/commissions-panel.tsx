import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Calculator, FileUp, Percent } from "lucide-react";
import { Link } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CloseRegisterDialog, useJobRegister } from "@/components/register-closing";
import { CLOSING_STATUS, type RegisterPerson } from "@/lib/register";
import { brl, errMsg } from "@/lib/format";

const pctText = (p: number) => `${String(Number(p)).replace(".", ",")}%`;

/** Payments: sales by person (typed by payment method, or imported) and the commission they give. */
export function CommissionsPanel({ jobId }: { jobId: string }) {
  // Lives inside "Vendas do evento" on the job page (RegisterSetup).
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["job-commissions", jobId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("job_commissions", { _job: jobId });
      if (error) return [];
      return data ?? [];
    },
  });
  const reg = useJobRegister(jobId);
  const [busy, setBusy] = useState<string | null>(null);
  const [pick, setPick] = useState("");
  const [pct, setPct] = useState("10");
  const [typing, setTyping] = useState<RegisterPerson | null>(null);
  if (!q.data?.length) return null;
  const sellers = new Map((reg.data?.people ?? []).map((p) => [p.booking_id, p]));
  const rows = q.data.filter((r) => r.commission_pct != null || sellers.has(r.booking_id));
  const others = q.data.filter((r) => r.commission_pct == null);
  const total = rows.reduce((s, r) => s + Number(r.commission ?? 0), 0);
  const lastClosing = (booking: string) => (reg.data?.closings ?? []).filter((c) => c.booking_id === booking).at(-1);
  async function setCommission(booking: string, value: number) {
    setBusy(booking);
    const { error } = await supabase.rpc("set_booking_commission", {
      _booking: booking,
      _pct: value,
    });
    setBusy(null);
    if (error) {
      toast.error(errMsg(error));
      return;
    }
    toast.success(value > 0 ? "Comissionado marcado. A pessoa foi avisada." : "Comissão retirada");
    setPick("");
    void qc.invalidateQueries({ queryKey: ["job-commissions", jobId] });
    void qc.invalidateQueries({ queryKey: ["job-register", jobId] });
    void qc.invalidateQueries({ queryKey: ["payment-board"] });
  }
  return (
    <div className="mt-4 border-t pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-bold">
          <Percent className="size-4 text-primary" /> Quem vende e comissões
        </h3>
        <Button asChild size="sm" variant="outline">
          <Link to="/contratante/vagas/$id/vendas" params={{ id: jobId }}><FileUp /> Importar arquivo</Link>
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        Lance as vendas de cada pessoa por forma de pagamento ou importe o arquivo do seu sistema. A comissão entra no
        pagamento junto com a diária. Total de comissões: <strong className="text-foreground">{brl(total)}</strong>
      </p>
      {!rows.length && <p className="mt-2 text-sm">Ninguém vende neste evento ainda. Ligue "Fecha caixa" no cargo acima ou marque um comissionado abaixo.</p>}
      <ul className="mt-3 divide-y">
        {rows.map((r) => {
          const c = lastClosing(r.booking_id);
          const seller = sellers.get(r.booking_id);
          return (
          <li
            key={r.booking_id}
            className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5 text-sm"
          >
            <span className="min-w-0 flex-1">
              <strong className="block truncate">{r.name ?? "Profissional"}</strong>
              <span className="text-muted-foreground">
                {r.role_label ?? "Equipe"} · {r.commission_pct != null ? `${pctText(Number(r.commission_pct))} das vendas` : "caixa, sem comissão"}
              </span>
              {c && (
                <span className={`ml-2 rounded-md px-1.5 py-0.5 text-xs font-bold ${c.status === "contestado" ? "bg-destructive-soft text-destructive" : c.status === "aceito" ? "bg-success-soft text-success" : "bg-muted text-muted-foreground"}`}>
                  {CLOSING_STATUS[c.status].label}
                </span>
              )}
              {!r.from_role && r.commission_pct != null && (
                <span className="ml-2 rounded-md bg-primary-soft px-1.5 py-0.5 text-xs font-bold text-primary">
                  Comissionado
                </span>
              )}
            </span>
            <span className="text-right tabular-nums">
              <span className="block text-muted-foreground">vendeu {brl(Number(r.sales))}</span>
              {r.commission_pct != null && <strong className="block">
                {r.manual
                  ? `bônus definido à mão ${brl(Number(r.commission ?? 0))}`
                  : `comissão ${brl(Number(r.commission ?? 0))}`}
              </strong>}
            </span>
            <span className="flex w-full items-center gap-2 sm:w-auto">
              {seller && reg.data?.can_type && (
                <Button
                  size="sm"
                  variant={c ? "ghost" : "outline"}
                  disabled={!r.entered || c?.status === "aceito"}
                  title={!r.entered ? "A pessoa não entrou no evento" : undefined}
                  onClick={() => setTyping(seller)}
                >
                  <Calculator /> {c ? (c.status === "contestado" ? "Corrigir vendas" : "Ver vendas") : "Lançar vendas"}
                </Button>
              )}
              {!r.from_role && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={busy === r.booking_id}
                  onClick={() => void setCommission(r.booking_id, 0)}
                >
                  Tirar
                </Button>
              )}
            </span>
          </li>
          );
        })}
      </ul>
      {others.length > 0 && (
        <div className="mt-3 flex flex-wrap items-end gap-2 rounded-xl bg-muted p-3">
          <label className="min-w-0 flex-1 text-sm font-semibold">
            Comissionado
            <select
              className="mt-1 h-9 w-full rounded-md border bg-background px-2 text-sm font-normal"
              value={pick}
              onChange={(e) => setPick(e.target.value)}
              aria-label="Pessoa comissionada"
            >
              <option value="">Quem vai ganhar comissão? (ex.: caixa atendendo mesas)</option>
              {others.map((r) => (
                <option key={r.booking_id} value={r.booking_id}>
                  {r.name ?? "Profissional"} · {r.role_label ?? "Equipe"}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm font-semibold">
            %
            <Input
              className="mt-1 h-9 w-20"
              inputMode="decimal"
              value={pct}
              onChange={(e) => setPct(e.target.value)}
              aria-label="Porcentagem da comissão"
            />
          </label>
          <Button
            size="sm"
            disabled={!pick || busy === pick}
            onClick={() => {
              const v = Number(pct.replace(",", "."));
              if (!(v > 0 && v <= 50)) {
                toast.error("Comissão de 0,5% a 50%");
                return;
              }
              void setCommission(pick, v);
            }}
          >
            Marcar comissionado
          </Button>
        </div>
      )}
      <p className="mt-2 text-xs text-muted-foreground">
        A taxa da GiraJob não incide sobre a comissão. Se a sua casa trata os 10% como taxa de
        serviço (gorjeta), confirme a forma de pagar com o seu contador.
      </p>
      {typing && reg.data && (
        <CloseRegisterDialog jobId={jobId} person={typing} reg={reg.data} onClose={() => setTyping(null)} />
      )}
    </div>
  );
}

/** Payments: just the result, with a way to the sales on the job page. */
export function CommissionsSummary({ jobId }: { jobId: string }) {
  const q = useQuery({
    queryKey: ["job-commissions", jobId],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("job_commissions", { _job: jobId });
      if (error) return [];
      return data ?? [];
    },
  });
  const rows = (q.data ?? []).filter((r) => r.commission_pct != null || Number(r.sales) > 0);
  if (!rows.length) return null;
  const total = rows.reduce((s, r) => s + Number(r.commission ?? 0), 0);
  const sold = rows.reduce((s, r) => s + Number(r.sales ?? 0), 0);
  return (
    <Link to="/contratante/vagas/$id" params={{ id: jobId }} hash="vendas"
      className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border bg-card px-4 py-3 text-sm shadow-card hover:bg-muted/50">
      <span className="flex items-center gap-2"><Percent className="size-4 text-primary" />
        Comissões do evento: <strong>{brl(total)}</strong>
        <span className="text-muted-foreground">· vendas {brl(sold)}</span></span>
      <span className="font-semibold text-primary">Ver vendas →</span>
    </Link>
  );
}

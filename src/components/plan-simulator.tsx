import { useMemo, useState } from "react";
import { AlertTriangle, Calculator, CheckCircle2, ChevronDown, XCircle } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/gj";
import { MoneyInput } from "@/components/money-input";
import { brl } from "@/lib/format";
import { moneyNumber } from "@/lib/masks";
import type { PlanOption } from "@/lib/billing";
import { ladderIssues, scenarioWinners, unitPriceAtLimit } from "@/lib/plan-simulator";

type AdminPlan = { id: string; name: string; kind: string; price: number; events_per_month: number | null; extra_event_price: number | null; min_months: number; active: boolean; public: boolean; description: string | null; unit?: string };

const toOption = (p: AdminPlan): PlanOption => ({ id: p.id, name: p.name, kind: p.kind, price: Number(p.price), events: p.events_per_month, extra_price: p.extra_event_price, min_months: p.min_months, description: p.description, unit: p.unit ?? "eventos" });

/** Admin: try prices before saving a plan — the ladder per unit, what breaks it and who wins for typical sizes. */
export function PlanSimulator({ plans }: { plans: AdminPlan[] }) {
  const [open, setOpen] = useState(false);
  const [unit, setUnit] = useState<"eventos" | "contratacoes">("contratacoes");
  const [d, setD] = useState({ name: "Plano em teste", price: "", limit: "", extra: "" });
  const draft: PlanOption | null = moneyNumber(d.price) > 0 && Number(d.limit) > 0
    ? { id: "teste", name: d.name.trim() || "Plano em teste", kind: "mensal", price: moneyNumber(d.price), events: Number(d.limit), extra_price: moneyNumber(d.extra), min_months: 0, description: null, unit }
    : null;
  const active = useMemo(() => plans.filter((p) => p.active && p.kind !== "cortesia").map(toOption), [plans]);
  const withDraft = draft ? [...active, draft] : active;
  const ladder = withDraft.filter((p) => p.kind === "mensal" && (p.unit ?? "eventos") === unit).sort((a, b) => Number(a.events) - Number(b.events));
  const issues = ladderIssues(withDraft, unit);
  const winners = scenarioWinners(withDraft.filter((p) => p.kind !== "avulsa" || active.some((a) => a.id === p.id)));
  const word = unit === "contratacoes" ? "pessoa" : "evento";

  return (
    <section className="rounded-2xl border bg-card shadow-card">
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} className="flex w-full items-center gap-3 p-4 text-left">
        <Calculator className="size-5 shrink-0 text-primary" />
        <span className="min-w-0 flex-1"><span className="block font-extrabold">Simulador de preços</span>
          <span className="block text-sm text-muted-foreground">Teste um preço antes de salvar: veja quanto sai por {word}, se a escada de planos faz sentido e qual plano cada tamanho de cliente escolheria.</span></span>
        <ChevronDown className={`size-5 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="space-y-5 border-t p-4">
          <div className="flex gap-2">
            {(["contratacoes", "eventos"] as const).map((u) => (
              <button key={u} type="button" onClick={() => setUnit(u)} className={`rounded-full border px-3 py-1.5 text-sm font-semibold ${unit === u ? "border-transparent bg-foreground text-background" : ""}`}>
                {u === "contratacoes" ? "Planos por pessoa" : "Planos por evento"}
              </button>
            ))}
          </div>

          <div className="grid gap-3 rounded-xl bg-muted/50 p-3 sm:grid-cols-4">
            <Field label="Nome do teste"><Input value={d.name} onChange={(e) => setD({ ...d, name: e.target.value })} /></Field>
            <Field label="Mensalidade (R$)"><MoneyInput value={d.price} onValueChange={(v) => setD({ ...d, price: v })} /></Field>
            <Field label={unit === "contratacoes" ? "Pessoas por mês" : "Eventos por mês"}><Input type="number" min={1} inputMode="numeric" value={d.limit} onChange={(e) => setD({ ...d, limit: e.target.value })} /></Field>
            <Field label={`Extra por ${word} (R$)`}><MoneyInput value={d.extra} onValueChange={(v) => setD({ ...d, extra: v })} /></Field>
          </div>

          <div className="overflow-x-auto rounded-xl border">
            <table className="w-full text-sm">
              <thead className="bg-muted text-left text-xs uppercase text-muted-foreground">
                <tr><th className="p-2.5">Plano</th><th className="p-2.5 text-right">Mensalidade</th><th className="p-2.5 text-right">Limite</th><th className="p-2.5 text-right">Por {word} no limite</th><th className="p-2.5 text-right">Extra</th></tr>
              </thead>
              <tbody>
                {!ladder.length && <tr><td colSpan={5} className="p-3 text-muted-foreground">Nenhum plano mensal ativo {unit === "contratacoes" ? "por pessoa" : "por evento"}. Preencha o teste acima.</td></tr>}
                {ladder.map((p) => (
                  <tr key={p.id} className={`border-t ${p.id === "teste" ? "bg-cta-soft/50 font-semibold" : ""}`}>
                    <td className="p-2.5">{p.name}{p.id === "teste" && <span className="ml-2 rounded bg-cta px-1.5 py-0.5 text-[11px] font-bold text-cta-foreground">teste</span>}</td>
                    <td className="p-2.5 text-right tabular-nums">{brl(p.price)}</td>
                    <td className="p-2.5 text-right tabular-nums">{Number(p.events).toLocaleString("pt-BR")}</td>
                    <td className="p-2.5 text-right tabular-nums">{brl(unitPriceAtLimit(p) ?? 0)}</td>
                    <td className="p-2.5 text-right tabular-nums">{Number(p.extra_price) > 0 ? brl(Number(p.extra_price)) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {ladder.length > 0 && (issues.length ? (
            <ul className="space-y-2">
              {issues.map((i) => (
                <li key={i.text} className={`flex items-start gap-2 rounded-xl p-3 text-sm ${i.level === "erro" ? "bg-destructive/10 text-destructive" : "bg-warning-soft text-warning"}`}>
                  {i.level === "erro" ? <XCircle className="mt-0.5 size-4 shrink-0" /> : <AlertTriangle className="mt-0.5 size-4 shrink-0" />}<span>{i.text}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="flex items-center gap-2 rounded-xl bg-success-soft p-3 text-sm font-semibold text-success"><CheckCircle2 className="size-4" /> A escada faz sentido: quanto maior o plano, mais barato cada {word}, e os extras não compensam ficar no plano menor.</p>
          ))}

          <div>
            <p className="mb-2 text-sm font-bold">Qual plano cada cliente escolheria (pela sugestão que a empresa vê)</p>
            <div className="overflow-x-auto rounded-xl border">
              <table className="w-full text-sm">
                <thead className="bg-muted text-left text-xs uppercase text-muted-foreground">
                  <tr><th className="p-2.5">Cliente por mês</th><th className="p-2.5">Mais em conta</th><th className="p-2.5 text-right">No mês</th><th className="p-2.5 text-right">Por evento</th><th className="p-2.5 text-right">Por pessoa</th></tr>
                </thead>
                <tbody>
                  {winners.map((w) => (
                    <tr key={w.label} className="border-t">
                      <td className="p-2.5">{w.label}</td>
                      <td className="p-2.5 font-semibold">{w.plan ?? "—"}</td>
                      <td className="p-2.5 text-right tabular-nums">{w.month != null ? brl(w.month) : "—"}</td>
                      <td className="p-2.5 text-right tabular-nums">{w.perEvent != null ? brl(w.perEvent) : "—"}</td>
                      <td className="p-2.5 text-right tabular-nums">{w.perPerson != null ? brl(w.perPerson) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">Usa os planos ativos (visíveis ou não) e o plano em teste. Nada é salvo: para valer, crie ou edite o plano acima.</p>
          </div>
        </div>
      )}
    </section>
  );
}

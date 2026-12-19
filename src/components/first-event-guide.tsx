import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, ChevronDown, Circle, Clock, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { useCan } from "@/lib/session";
import { firstSteps, stepsProgress, type FirstStepsData } from "@/lib/first-steps";

const HIDE_KEY = (id: string) => `gj-first-steps-hidden:${id}`;

/** Company home: the path to the first event, step by step, until it is paid and reviewed. */
export function FirstEventGuide({ companyId }: { companyId: string }) {
  const owner = useCan("dono");
  const [hidden, setHidden] = useState(() => {
    try { return localStorage.getItem(HIDE_KEY(companyId)) === "1"; } catch { return false; }
  });
  const [open, setOpen] = useState(true);
  const q = useQuery({
    queryKey: ["company-first-steps", companyId],
    enabled: !!companyId && owner && !hidden,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("company_first_steps", { _company: companyId });
      if (error) throw error;
      return data as unknown as FirstStepsData;
    },
  });
  if (!owner || hidden || !q.data || q.data.show === false) return null;
  const steps = firstSteps(q.data);
  const p = stepsProgress(steps);
  if (p.finished) return null;
  function hide() {
    try { localStorage.setItem(HIDE_KEY(companyId), "1"); } catch { /* private mode */ }
    setHidden(true);
  }
  return (
    <section className="rounded-2xl border-2 border-primary/25 bg-card p-4 shadow-card">
      <div className="flex items-start justify-between gap-3">
        <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setOpen(!open)} aria-expanded={open}>
          <p className="text-xs font-bold uppercase tracking-wide text-primary">Seu primeiro evento</p>
          <p className="font-extrabold">{p.done} de {p.total} passos{p.next ? ` · agora: ${p.next.title.toLowerCase()}` : ""}</p>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${(p.done / p.total) * 100}%` }} />
          </div>
        </button>
        <div className="flex shrink-0 items-center gap-1">
          <button type="button" aria-label={open ? "Recolher" : "Abrir"} onClick={() => setOpen(!open)} className="grid size-8 place-items-center rounded-full hover:bg-muted">
            <ChevronDown className={`size-4 transition-transform ${open ? "rotate-180" : ""}`} />
          </button>
          <button type="button" aria-label="Esconder o roteiro" onClick={hide} className="grid size-8 place-items-center rounded-full text-muted-foreground hover:bg-muted">
            <X className="size-4" />
          </button>
        </div>
      </div>
      {open && (
        <ol className="mt-4 space-y-3">
          {steps.map((s, i) => {
            const current = s === p.next;
            return (
              <li key={s.key} className={`flex gap-3 rounded-xl p-2 ${current ? "bg-primary-soft/50" : ""}`}>
                <span className="mt-0.5 shrink-0">
                  {s.done ? <CheckCircle2 className="size-5 text-success" />
                    : s.waiting ? <Clock className="size-5 text-warning" />
                    : <Circle className={`size-5 ${current ? "text-primary" : "text-muted-foreground/50"}`} />}
                </span>
                <div className="min-w-0 flex-1">
                  <p className={`font-bold ${s.done ? "text-muted-foreground line-through decoration-1" : ""}`}>
                    {i + 1}. {s.title}
                    {s.waiting && !s.done && <span className="ml-2 rounded-full bg-warning-soft px-2 py-0.5 text-xs font-bold text-warning no-underline">{s.waiting}</span>}
                  </p>
                  {!s.done && <p className="mt-0.5 text-sm text-muted-foreground">{s.text}</p>}
                  {!s.done && s.action && (
                    <Button asChild size="sm" variant={current ? "cta" : "outline"} className="mt-2">
                      <Link to={s.action.link.to as never} params={s.action.link.params as never}>{s.action.label}</Link>
                    </Button>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      )}
      <p className="mt-3 text-xs text-muted-foreground">Dúvidas? Veja <Link to="/contratante/como-funciona" className="font-semibold text-primary hover:underline">Como funciona</Link> ou fale com a GiraJob em Ajuda.</p>
    </section>
  );
}

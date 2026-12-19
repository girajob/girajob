import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ChevronDown, Circle, Clock, Sparkles, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { useCan } from "@/lib/session";
import { errMsg } from "@/lib/format";
import { EXTRAS, firstSteps, guideVisible, stepsProgress, type FirstStepsData } from "@/lib/first-steps";

/** Company home: new companies get the path to the first event; older ones see it once as a tour ("Entendi"). */
export function FirstEventGuide({ companyId }: { companyId: string }) {
  const owner = useCan("dono");
  const qc = useQueryClient();
  const [open, setOpen] = useState(true);
  const [extras, setExtras] = useState(false);
  const [busy, setBusy] = useState(false);
  const key = ["company-first-steps", companyId];
  const q = useQuery({
    queryKey: key,
    enabled: !!companyId && owner,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("company_first_steps", { _company: companyId });
      if (error) throw error;
      return data as unknown as FirstStepsData;
    },
  });
  if (!owner || !q.data) return null;
  const steps = firstSteps(q.data);
  const p = stepsProgress(steps);
  if (!guideVisible(q.data, p.finished)) return null;
  const tour = q.data.mode === "antigo";

  async function dismiss() {
    setBusy(true);
    const { error } = await supabase.rpc("dismiss_first_steps", { _company: companyId });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    qc.setQueryData(key, { ...q.data, dismissed: true });
  }

  return (
    <section className="rounded-2xl border-2 border-primary/25 bg-card p-4 shadow-card">
      <div className="flex items-start justify-between gap-3">
        <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setOpen(!open)} aria-expanded={open}>
          <p className="text-xs font-bold uppercase tracking-wide text-primary">{tour ? "Confira o que dá para fazer no GiraJob" : "Seu primeiro evento"}</p>
          <p className="font-extrabold">
            {p.finished ? "Você já usa tudo o que é essencial" : `${p.done} de ${p.total} passos${p.next ? ` · ${tour ? "falta" : "agora"}: ${p.next.title.toLowerCase()}` : ""}`}
          </p>
          <div className="mt-2 h-2 overflow-hidden rounded-full bg-muted">
            <div className="h-full rounded-full bg-primary transition-all" style={{ width: `${(p.done / p.total) * 100}%` }} />
          </div>
        </button>
        <div className="flex shrink-0 items-center gap-1">
          <button type="button" aria-label={open ? "Recolher" : "Abrir"} onClick={() => setOpen(!open)} className="grid size-8 place-items-center rounded-full hover:bg-muted">
            <ChevronDown className={`size-4 transition-transform ${open ? "rotate-180" : ""}`} />
          </button>
          <button type="button" aria-label="Fechar o roteiro de vez" disabled={busy} onClick={() => void dismiss()} className="grid size-8 place-items-center rounded-full text-muted-foreground hover:bg-muted">
            <X className="size-4" />
          </button>
        </div>
      </div>
      {open && (
        <>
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
                      {s.waiting && !s.done && <span className="ml-2 rounded-full bg-warning-soft px-2 py-0.5 text-xs font-bold text-warning">{s.waiting}</span>}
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

          <div className="mt-3 rounded-xl border bg-muted/30">
            <button type="button" onClick={() => setExtras(!extras)} aria-expanded={extras} className="flex w-full items-center gap-2 p-3 text-left">
              <Sparkles className="size-4 shrink-0 text-primary" />
              <span className="flex-1"><span className="font-bold">Conheça os extras</span> <span className="text-sm text-muted-foreground">· opcionais, use se precisar</span></span>
              <ChevronDown className={`size-4 transition-transform ${extras ? "rotate-180" : ""}`} />
            </button>
            {extras && (
              <ul className="space-y-2 px-3 pb-3 text-sm">
                {EXTRAS.map((e) => (
                  <li key={e.title}>
                    <span className="font-bold">{e.title}:</span> <span className="text-muted-foreground">{e.text}</span>
                    {e.link && <> <Link to={e.link as never} className="font-semibold text-primary hover:underline">Abrir</Link></>}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs text-muted-foreground">Dúvidas? <Link to="/contratante/como-funciona" className="font-semibold text-primary hover:underline">Como funciona</Link> ou Ajuda.</p>
            {tour && <Button size="sm" variant="cta" disabled={busy} onClick={() => void dismiss()}>Entendi</Button>}
          </div>
        </>
      )}
    </section>
  );
}

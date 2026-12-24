import { useQuery } from "@tanstack/react-query";
import { UserMinus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { deletionConclusion, reasonLabel, share, type DeletionReport } from "@/lib/account-deletion";
import { deltaText } from "@/lib/admin-home";
import { fmtDate } from "@/lib/format";

/** Admin panel: "Contas excluídas" in the panel's period (admin_account_deletions, 0260). No names. */
export function AdminDeletions({ from, to, prevLabel, periodLabel }: { from: string; to: string; prevLabel: string; periodLabel: string }) {
  const q = useQuery({
    queryKey: ["admin-account-deletions", from.slice(0, 13)],
    staleTime: 120_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_account_deletions", { _from: from, _to: to });
      if (error) throw error;
      return data as unknown as DeletionReport;
    },
  });
  const r = q.data;
  if (!r) return null;
  const delta = deltaText(r.total, r.previous, prevLabel);
  const known = r.total - r.profile.unknown;
  const conclusion = deletionConclusion(r);
  const max = Math.max(1, ...r.by_reason.map((x) => x.n));
  const steps = [
    { label: "Nunca se candidatou", n: r.profile.never_applied },
    { label: "Se candidatou e não foi contratado", n: r.profile.applied_not_hired },
    { label: "Foi contratado e não trabalhou", n: r.profile.hired_not_worked },
    { label: "Chegou a trabalhar", n: r.profile.worked },
  ];
  const tenure = [
    { label: "Menos de 7 dias", n: r.tenure.d7 }, { label: "7 a 30 dias", n: r.tenure.d30 },
    { label: "1 a 3 meses", n: r.tenure.d90 }, { label: "Mais de 3 meses", n: r.tenure.more },
  ];

  return (
    <section className="min-w-0 space-y-4 rounded-2xl border bg-card p-5 shadow-card">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold"><UserMinus className="size-5" /> Contas excluídas</h2>
          <p className="text-sm text-muted-foreground">
            {r.total} {r.total === 1 ? "conta excluída" : "contas excluídas"} {periodLabel}{delta ? ` · ${delta}` : ""} · {r.all_time} desde o início
          </p>
        </div>
      </div>

      {!r.total ? <p className="rounded-xl bg-muted p-3 text-sm text-muted-foreground">Ninguém excluiu a conta neste período.</p> : (
        <>
          {conclusion && <p className="rounded-xl bg-primary-soft p-3 text-sm font-semibold text-primary">{conclusion}</p>}

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <div className="min-w-0 space-y-2">
              <p className="text-sm font-bold">Motivos</p>
              <ul className="space-y-1.5">
                {r.by_reason.map((x) => (
                  <li key={x.code} className="text-sm">
                    <div className="flex justify-between gap-2"><span className="min-w-0 truncate">{reasonLabel(x.code)}</span><span className="shrink-0 font-semibold">{x.n} · {share(x.n, r.total)}%</span></div>
                    <div className="mt-0.5 h-1.5 rounded-full bg-muted"><div className="h-1.5 rounded-full bg-primary" style={{ width: `${(x.n / max) * 100}%` }} /></div>
                  </li>
                ))}
              </ul>
            </div>

            <div className="min-w-0 space-y-2">
              <p className="text-sm font-bold">Até onde chegaram no GiraJob</p>
              {known > 0 ? (
                <ul className="space-y-1 text-sm">
                  {steps.map((s) => <li key={s.label} className="flex justify-between gap-2"><span>{s.label}</span><span className="font-semibold">{s.n} · {share(s.n, known)}%</span></li>)}
                  <li className="flex justify-between gap-2 text-muted-foreground"><span>Com cadastro pendente</span><span>{r.profile.pending}</span></li>
                </ul>
              ) : <p className="text-sm text-muted-foreground">Sem esse detalhe para as exclusões feitas antes desta versão.</p>}
              {r.profile.unknown > 0 && known > 0 && <p className="text-xs text-muted-foreground">{r.profile.unknown} excluídas antes desta versão ficam fora dessa conta.</p>}
            </div>

            <div className="min-w-0 space-y-2">
              <p className="text-sm font-bold">Tempo de cadastro</p>
              <ul className="space-y-1 text-sm">{tenure.map((t) => <li key={t.label} className="flex justify-between gap-2"><span>{t.label}</span><span className="font-semibold">{t.n}</span></li>)}</ul>
            </div>

            <div className="min-w-0 space-y-2">
              <p className="text-sm font-bold">Cidades</p>
              <ul className="space-y-1 text-sm">{r.by_city.map((c) => <li key={c.city} className="flex justify-between gap-2"><span className="min-w-0 truncate">{c.city}</span><span className="font-semibold">{c.n}</span></li>)}</ul>
            </div>
          </div>

          {r.recent.some((x) => x.text) && (
            <div className="space-y-2 border-t pt-3">
              <p className="text-sm font-bold">O que escreveram <span className="font-normal text-muted-foreground">(sem nome)</span></p>
              <ul className="space-y-2">
                {r.recent.filter((x) => x.text).slice(0, 8).map((x, i) => (
                  <li key={i} className="rounded-xl bg-muted p-3 text-sm">
                    <p>“{x.text}”</p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {fmtDate(x.at)}{x.code ? ` · ${reasonLabel(x.code)}` : ""}{x.city ? ` · ${x.city}` : ""}{x.days != null ? ` · ${x.days} ${x.days === 1 ? "dia" : "dias"} de cadastro` : ""}{x.worked ? ` · trabalhou ${x.worked}×` : ""}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </section>
  );
}

import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CalendarSearch } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Input } from "@/components/ui/input";
import { EmptyState, PageHeader, Spinner } from "@/components/gj";
import { fmtShift } from "@/lib/format";
import { EventPicture } from "@/components/event-picture";
import { cn } from "@/lib/utils";

/** Admin: every job, to open one and check the team. */
export const Route = createFileRoute("/_authenticated/admin/eventos/")({
  head: () => ({ meta: [{ title: "Eventos — GiraJob" }] }),
  component: AdminEvents,
});

const WHEN = [{ v: "agora", label: "Acontecendo" }, { v: "proximos", label: "Próximos" }, { v: "passados", label: "Passados" }, { v: "todos", label: "Todos" }] as const;

function AdminEvents() {
  const [when, setWhen] = useState<(typeof WHEN)[number]["v"]>("proximos");
  const [q, setQ] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => { const t = setTimeout(() => setDebounced(q.trim()), 350); return () => clearTimeout(t); }, [q]);
  const list = useQuery({
    queryKey: ["admin-jobs-list", when, debounced],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_jobs_list", { _q: debounced, _when: when, _limit: 150 });
      if (error) throw error;
      return data ?? [];
    },
  });
  return (
    <div className="space-y-4">
      <PageHeader title="Eventos" subtitle="Abra qualquer vaga para conferir a equipe contratada: quem entrou, nota de cada pessoa e se combina com a função." />
      <div className="flex flex-wrap items-center gap-2">
        <div role="radiogroup" aria-label="Quando" className="flex flex-wrap gap-1.5">
          {WHEN.map((w) => (
            <button key={w.v} type="button" role="radio" aria-checked={when === w.v} onClick={() => setWhen(w.v)}
              className={cn("rounded-full border px-3 py-1.5 text-sm font-semibold", when === w.v ? "border-primary bg-primary text-primary-foreground" : "border-border")}>{w.label}</button>
          ))}
        </div>
        <Input className="max-w-xs" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por vaga, empresa ou cidade" />
      </div>
      {list.isLoading ? <Spinner /> : !list.data?.length ? <EmptyState icon={CalendarSearch} title="Nenhum evento encontrado" /> : (
        <ul className="space-y-2">
          {list.data.map((j) => (
            <li key={j.id}>
              <Link to="/admin/eventos/$id" params={{ id: j.id }} className="flex gap-3 rounded-2xl border bg-card p-3 shadow-card transition hover:border-primary">
                <EventPicture banner={j.banner_url} logo={j.logo_url} className="size-20 shrink-0 rounded-xl sm:size-24" />
                <span className="min-w-0 flex-1 space-y-1">
                  <span className="line-clamp-2 font-bold leading-snug">{j.title}</span>
                  <span className="block truncate text-sm text-muted-foreground">{j.company_name}</span>
                  <span className="block text-sm text-muted-foreground">{j.city}/{j.state} · {fmtShift(j.starts_at, j.ends_at)}</span>
                  <span className="flex flex-wrap gap-1.5 pt-0.5">
                    <span className="rounded-md bg-muted px-1.5 py-0.5 text-xs font-bold tabular-nums">{j.hired}/{j.positions} contratados</span>
                    {j.entered > 0 && <span className="rounded-md bg-success-soft px-1.5 py-0.5 text-xs font-bold text-success">{j.entered} entraram</span>}
                    {j.no_shows > 0 && <span className="rounded-md bg-destructive/10 px-1.5 py-0.5 text-xs font-bold text-destructive">{j.no_shows} faltas</span>}
                    {j.approval === "pendente" && <span className="rounded-md bg-cta-soft px-1.5 py-0.5 text-xs font-bold text-cta-ink">Em análise</span>}
                    {j.status === "closed" && <span className="rounded-md bg-muted px-1.5 py-0.5 text-xs font-bold">Encerrada</span>}
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}


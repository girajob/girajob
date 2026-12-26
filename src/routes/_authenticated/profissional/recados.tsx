import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, MessageSquare } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { EmptyState, PageHeader, Spinner } from "@/components/gj";
import { fmtDate, fmtTime } from "@/lib/format";
import { RESPONSE_LABEL, type RecadoResponse } from "@/lib/recados";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/profissional/recados")({
  head: () => ({ meta: [{ title: "Recados — GiraJob" }] }),
  component: Recados,
});

export const myRecadosQuery = {
  queryKey: ["my-recados"],
  queryFn: async () => {
    const { data, error } = await supabase.rpc("my_messages");
    if (error) throw error;
    return data ?? [];
  },
};

function Recados() {
  const q = useQuery({ ...myRecadosQuery, refetchInterval: 30_000 });
  const rows = q.data ?? [];
  return (
    <div className="space-y-4">
      <PageHeader title="Recados" subtitle="Mensagens das empresas durante os seus eventos. Ficam aqui até 24 h depois do fim do evento. Seu telefone não é mostrado para elas." />
      {q.isLoading ? <Spinner /> : !rows.length ? (
        <EmptyState icon={MessageSquare} title="Nenhum recado agora" text="Quando uma empresa mandar um recado sobre um evento, ele aparece aqui e no seu celular, e fica até 24 h depois do fim do evento." />
      ) : (
        <ul className="space-y-2">
          {rows.map((r) => (
            <li key={r.id}>
              <Link to="/profissional/recado/$id" params={{ id: r.id }}
                className={cn("flex items-center gap-3 rounded-2xl border bg-card p-3 shadow-card", !r.read_at && "border-primary", r.priority === "urgente" && !r.response && "border-destructive")}>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2 text-xs text-muted-foreground">
                    {r.priority === "urgente" && <span className="rounded bg-destructive px-1.5 py-0.5 text-[10px] font-extrabold tracking-wide text-destructive-foreground">URGENTE</span>}
                    {!r.read_at && <span className="rounded bg-primary px-1.5 py-0.5 text-[10px] font-extrabold tracking-wide text-primary-foreground">NOVO</span>}
                    {r.company_name} · {fmtDate(r.created_at)} {fmtTime(r.created_at)}
                  </span>
                  <span className="block truncate font-semibold">{r.place ? `Vá até: ${r.place} · ` : ""}{r.body}</span>
                  <span className="block truncate text-xs text-muted-foreground">{r.job_title}{r.response ? ` · Você respondeu: ${r.response === "texto" && r.response_note ? `“${r.response_note}”` : RESPONSE_LABEL[r.response as RecadoResponse] ?? "respondeu"}` : ""}</span>
                </span>
                <ChevronRight className="size-5 shrink-0 text-muted-foreground" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

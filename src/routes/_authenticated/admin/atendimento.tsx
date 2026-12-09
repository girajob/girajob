import { createFileRoute } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Inbox } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader, Spinner, StatusPill } from "@/components/gj";
import { SupportThreadDialog } from "@/components/support";
import { fmtDate, fmtTime } from "@/lib/format";
import { STATUS_LABEL, TOPIC_LABEL, type Topic } from "@/lib/support";

export const Route = createFileRoute("/_authenticated/admin/atendimento")({
  head: () => ({ meta: [{ title: "Atendimento — GiraJob" }] }),
  component: Support,
});

const FILTERS = [{ v: "aberto", l: "Esperando resposta" }, { v: "respondido", l: "Respondidos" }, { v: "resolvido", l: "Resolvidos" }, { v: "", l: "Todos" }];

function Support() {
  const [status, setStatus] = useState("aberto");
  const [open, setOpen] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ["admin-support", status],
    queryFn: async () => { const { data, error } = await supabase.rpc("admin_support_requests", status ? { _status: status } : {}); if (error) throw error; return data ?? []; },
    refetchInterval: 60_000,
  });
  return (
    <div className="space-y-6">
      <PageHeader title="Atendimento" subtitle="Mensagens de trabalhadores e empresas enviadas pelo app. Responda aqui: a pessoa recebe um aviso." />
      <div className="flex flex-wrap gap-2">{FILTERS.map((f) => <Button key={f.v} size="sm" variant={status === f.v ? "cta" : "outline"} onClick={() => setStatus(f.v)}>{f.l}</Button>)}</div>
      {q.isLoading ? <Spinner /> : q.isError ? <p role="alert" className="text-destructive">Não foi possível carregar.</p> : !q.data?.length ? (
        <EmptyState icon={Inbox} title="Nada por aqui" text="Quando alguém escrever para a GiraJob, a mensagem aparece aqui." />
      ) : (
        <ul className="divide-y rounded-2xl border bg-card shadow-card">
          {q.data.map((r) => {
            const st = STATUS_LABEL[r.status] ?? { label: r.status, tone: "draft" };
            return (
              <li key={r.id}>
                <button type="button" onClick={() => setOpen(r.id)} className="flex w-full flex-wrap items-center gap-3 p-4 text-left hover:bg-muted/40">
                  <span className="min-w-0 flex-1">
                    <span className="block font-bold">{r.who ?? "Sem nome"}{r.company ? ` · ${r.company}` : r.account_type === "professional" ? " · profissional" : ""}</span>
                    <span className="block text-sm"><strong>{TOPIC_LABEL[r.topic as Topic] ?? r.topic}</strong> · {r.last_from_girajob ? "Você: " : ""}{r.last_body ?? "Anexo"}</span>
                    <span className="block text-xs text-muted-foreground">{r.phone ?? "sem telefone"} · {r.messages} {Number(r.messages) === 1 ? "mensagem" : "mensagens"} · {fmtDate(r.updated_at)} {fmtTime(r.updated_at)}</span>
                  </span>
                  <StatusPill status={st.tone} label={st.label} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {open && <SupportThreadDialog requestId={open} onClose={() => setOpen(null)} canClose staff />}
    </div>
  );
}

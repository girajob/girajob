import { createFileRoute } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Input } from "@/components/ui/input";
import { PageHeader, Spinner, StatusPill } from "@/components/gj";
import { PROFILE_STATUS_LABEL } from "@/lib/jobs";
import { errMsg, fmtDate } from "@/lib/format";
import type { Database } from "@/integrations/supabase/types";
import { SwitchToProButton } from "@/components/switch-to-pro";

export const Route = createFileRoute("/_authenticated/admin/usuarios")({
  validateSearch: (s: Record<string, unknown>): { q?: string } => (typeof s["q"] === "string" && s["q"] ? { q: s["q"] } : {}),
  head: () => ({ meta: [{ title: "Usuários — GiraJob" }] }),
  component: UsersPage,
});

type Status = Database["public"]["Enums"]["profile_status"];
const TYPE: Record<string, string> = { contractor: "Contratante", professional: "Profissional", admin: "Admin" };

function UsersPage() {
  const { q: initial } = Route.useSearch();
  const [search, setSearch] = useState(initial ?? "");
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["admin-users", search],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_list_users", search ? { _search: search } : {});
      if (error) throw error;
      return data;
    },
  });
  async function setStatus(id: string, status: Status) {
    const { error } = await supabase.rpc("admin_set_profile_status", { _user: id, _status: status });
    if (error) { toast.error(errMsg(error)); return; }
    toast.success("Status atualizado");
    qc.invalidateQueries({ queryKey: ["admin-users"] });
  }
  return (
    <div>
      <PageHeader title="Usuários" />
      <Input placeholder="Buscar por nome, cidade ou e-mail" value={search} onChange={(e) => setSearch(e.target.value)} className="mb-4 max-w-sm" />
      {q.isLoading ? <Spinner /> : q.isError ? (
        <p className="rounded-2xl border border-destructive/30 bg-destructive/10 p-4 text-sm font-semibold text-destructive">Não foi possível carregar os usuários: {errMsg(q.error)}</p>
      ) : !q.data?.length ? (
        <p className="rounded-2xl border bg-card p-4 text-sm text-muted-foreground">Ninguém encontrado.</p>
      ) : (
        <ul className="divide-y overflow-hidden rounded-2xl border bg-card shadow-card">
          {q.data.map((u) => (
            <li key={u.id} className="space-y-2 p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-bold">{u.full_name?.trim() || "Sem nome"}{u.is_admin && <span className="ml-2 text-xs text-cta-ink">admin</span>}</p>
                  <p className="break-all text-xs text-muted-foreground">{u.email ?? "sem e-mail"}{u.sign_in ? ` · entra com ${u.sign_in}` : ""}</p>
                  <p className="text-xs text-muted-foreground">
                    {u.account_type ? TYPE[u.account_type] ?? u.account_type : "Sem tipo"} · {u.city ? `${u.city}${u.state ? `/${u.state}` : ""}` : "sem cidade"}
                    {u.phone ? ` · ${u.phone}` : ""} · desde {fmtDate(u.created_at)}
                  </p>
                </div>
                <StatusPill status={u.status} label={PROFILE_STATUS_LABEL[u.status]} />
              </div>
              <RepeatHints u={u} onSearch={setSearch} />
              <div className="flex flex-wrap items-center gap-2">
                <select aria-label="Mudar status" className="h-8 rounded-lg border bg-card px-2 text-sm" value={u.status} onChange={(e) => setStatus(u.id, e.target.value as Status)}>
                  {Object.entries(PROFILE_STATUS_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                </select>
                {u.account_type !== "professional" && u.account_type !== "seller" && !u.is_admin && <SwitchToProButton userId={u.id} name={u.full_name} />}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Strong hints (same CPF, same phone) and a weak one (same name: many people share a name). */
function RepeatHints({ u, onSearch }: { u: { full_name: string | null; same_cpf: number; same_phone: number; same_name: number }; onSearch: (q: string) => void }) {
  const items = [
    u.same_cpf > 0 && { tone: "bg-destructive/10 text-destructive", text: `Mesmo CPF de outra conta${u.same_cpf > 1 ? ` (${u.same_cpf})` : ""}` },
    u.same_phone > 0 && { tone: "bg-warning-soft text-warning", text: `Mesmo telefone de outra conta${u.same_phone > 1 ? ` (${u.same_phone})` : ""}` },
    u.same_name > 0 && { tone: "bg-muted text-muted-foreground", text: `Mesmo nome de outra conta${u.same_name > 1 ? ` (${u.same_name})` : ""} · pode ser outra pessoa` },
  ].filter(Boolean) as { tone: string; text: string }[];
  if (!items.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map((i) => (
        <button key={i.text} type="button" onClick={() => u.full_name && onSearch(u.full_name.trim())} className={`rounded-full px-2 py-0.5 text-xs font-bold ${i.tone}`}>{i.text}</button>
      ))}
    </div>
  );
}

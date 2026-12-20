import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { Building2, ChevronDown, ChevronRight, Search, UserPlus, UserRound, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Input } from "@/components/ui/input";
import { EmptyState, Spinner } from "@/components/gj";
import { fmtTime } from "@/lib/format";
import { useMediaUrl } from "@/lib/media";
import { ProDocuments } from "@/components/admin-pro-documents";
import { countByFilter, dayGroups, filterRegs, regLabel, regType, REG_FILTERS, type RecentReg, type RegFilter } from "@/lib/recent-regs";
import { FileViewer } from "@/components/file-viewer";

const PERIODS = [7, 30, 90];
const TONE: Record<string, string> = {
  profissionais: "bg-primary-soft text-primary",
  empresas: "bg-cta-soft text-cta-ink",
  sem_tipo: "bg-muted text-muted-foreground",
  outros: "bg-muted text-muted-foreground",
};

export function RecentRegistrations() {
  const [days, setDays] = useState(7);
  const [filter, setFilter] = useState<RegFilter>("todos");
  const [q, setQ] = useState("");
  const regs = useQuery({
    queryKey: ["admin-registrations", days],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("admin_new_registrations", { _days: days });
      if (error) throw error;
      return (data ?? []) as RecentReg[];
    },
  });
  const all = regs.data ?? [];
  const counts = useMemo(() => countByFilter(all), [all]);
  const groups = useMemo(() => dayGroups(filterRegs(all, filter, q)), [all, filter, q]);
  const shown = groups.reduce((n, g) => n + g.rows.length, 0);

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-xl font-extrabold">Chegaram recentemente</h2>
        {!regs.isLoading && <span className="text-sm text-muted-foreground">{shown} de {all.length}</span>}
      </div>

      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por nome ou cidade" className="h-11 rounded-xl pl-9 pr-9" />
        {q && (
          <button type="button" aria-label="Limpar busca" onClick={() => setQ("")} className="absolute right-2 top-1/2 grid size-7 -translate-y-1/2 place-items-center rounded-full text-muted-foreground hover:bg-muted">
            <X className="size-4" />
          </button>
        )}
      </div>

      <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        {REG_FILTERS.map((f) => (
          <button key={f.key} type="button" onClick={() => setFilter(f.key)}
            className={`shrink-0 rounded-full border px-3 py-1.5 text-sm font-semibold ${filter === f.key ? "border-transparent bg-foreground text-background" : "bg-card"}`}>
            {f.label} <span className="opacity-70">{counts[f.key]}</span>
          </button>
        ))}
      </div>
      <div className="flex items-center gap-1 text-sm">
        <span className="mr-1 text-muted-foreground">Período:</span>
        {PERIODS.map((d) => (
          <button key={d} type="button" onClick={() => setDays(d)}
            className={`rounded-lg px-2.5 py-1 font-semibold ${days === d ? "bg-cta text-cta-foreground" : "text-muted-foreground hover:bg-muted"}`}>
            {d} dias
          </button>
        ))}
      </div>

      {regs.isLoading ? <Spinner /> : !all.length ? (
        <EmptyState icon={UserPlus} title="Nenhum cadastro no período" text="Amplie o período para ver cadastros mais antigos." />
      ) : !shown ? (
        <p className="rounded-2xl border bg-card p-4 text-sm text-muted-foreground">Ninguém encontrado com essa busca.</p>
      ) : (
        <div className="space-y-4">
          {groups.map((g) => (
            <div key={g.label}>
              <p className="mb-1.5 px-1 text-xs font-bold uppercase tracking-wide text-muted-foreground">{g.label} · {g.rows.length}</p>
              <ul className="divide-y overflow-hidden rounded-2xl border bg-card shadow-card">
                {g.rows.map((r) => <RegRow key={`${r.kind}-${r.id}`} r={r} />)}
              </ul>
            </div>
          ))}
        </div>
      )}
      <p className="text-xs text-muted-foreground">Para ter um vendedor, use o convite em <Link to="/admin/vendedores" className="font-semibold text-primary hover:underline">Vendedores e comissões</Link>.</p>
    </section>
  );
}

function RegRow({ r }: { r: RecentReg }) {
  const [open, setOpen] = useState(false);
  const t = regType(r);
  const pro = r.kind !== "company";
  const body = (
    <>
      <div className={`grid size-9 shrink-0 place-items-center rounded-xl ${TONE[t]}`}>
        {r.kind === "company" ? <Building2 className="size-4" /> : <UserRound className="size-4" />}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate font-bold">{r.name?.trim() || "Sem nome"}</p>
        <p className="truncate text-xs text-muted-foreground">
          <span className={`mr-1.5 rounded px-1.5 py-0.5 text-[11px] font-bold ${TONE[t]}`}>{regLabel(r)}</span>
          {r.city ? `${r.city}/${r.state ?? ""}` : "Local não informado"} · {fmtTime(r.created_at)}
        </p>
      </div>
      {pro
        ? <ChevronDown className={`size-4 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`} />
        : <ChevronRight className="size-4 shrink-0 text-muted-foreground" />}
    </>
  );
  const cls = "flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-muted/50";
  if (!pro) return <li><Link to="/admin/empresas" className={cls}>{body}</Link></li>;
  return (
    <li>
      <button type="button" className={cls} aria-expanded={open} onClick={() => setOpen(!open)}>{body}</button>
      {open && <RegDetails id={r.id} name={r.name} />}
    </li>
  );
}

const STATUS_TEXT: Record<string, string> = {
  incomplete: "Cadastro incompleto", pending_verification: "Aguardando aprovação", approved: "Aprovado", rejected: "Recusado", blocked: "Bloqueado",
};

/** Selfie and attached ID files of a person, opened from the list. */
function RegDetails({ id, name }: { id: string; name: string | null }) {
  const prof = useQuery({
    queryKey: ["admin-reg-profile", id],
    queryFn: async () => {
      const { data, error } = await supabase.from("profiles").select("avatar_url, status, phone").eq("id", id).maybeSingle();
      if (error) throw error;
      return data;
    },
  });
  const photo = useMediaUrl(prof.data?.avatar_url);
  return (
    <div className="space-y-3 border-t bg-muted/30 px-3 py-3">
      {prof.isLoading ? <Spinner /> : (
        <>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <span className="rounded-full bg-card px-2.5 py-0.5 font-semibold">{STATUS_TEXT[prof.data?.status ?? ""] ?? "—"}</span>
            {prof.data?.phone && <span className="text-muted-foreground">{prof.data.phone}</span>}
          </div>
          <div className="flex flex-wrap gap-2">
            <div>
              <p className="mb-1 text-xs font-bold text-muted-foreground">Selfie</p>
              {photo
                ? <FileViewer url={photo} title={`Selfie de ${name ?? "profissional"}`}><img src={photo} alt={`Selfie de ${name ?? "profissional"}`} className="h-28 w-28 rounded-xl border object-cover" /></FileViewer>
                : <p className="grid h-28 w-28 place-items-center rounded-xl border bg-card p-2 text-center text-xs text-muted-foreground">Sem selfie</p>}
            </div>
            <div>
              <p className="mb-1 text-xs font-bold text-muted-foreground">Documento</p>
              <ProDocuments professionalId={id} />
            </div>
          </div>
          <Link to="/admin/usuarios" search={{ q: name ?? "" }} className="inline-block text-sm font-semibold text-primary hover:underline">Abrir em Usuários</Link>
        </>
      )}
    </div>
  );
}

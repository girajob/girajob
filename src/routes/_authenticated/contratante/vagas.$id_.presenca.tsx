import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { ArrowLeft, Download, Printer, Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { CompanyLogo, EmptyState, PageHeader, Spinner } from "@/components/gj";
import { jobQuery } from "@/lib/pro-queries";
import { useMe } from "@/lib/session";
import { errMsg, fmtShift, fmtTime } from "@/lib/format";
import { attendanceCell, attendanceColumns, attendanceCsv, attendanceSheets, type AttendanceRow, type SheetOptions } from "@/lib/attendance";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/contratante/vagas/$id_/presenca")({
  head: () => ({ meta: [{ title: "Lista de presença — GiraJob" }, { name: "description", content: "Monte, imprima e baixe a lista de presença da equipe do seu evento, por setor." }, { property: "og:title", content: "Lista de presença — GiraJob" }, { property: "og:description", content: "Lista de presença do evento para imprimir ou baixar em planilha." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: Attendance,
});

const FULL_CPF_WARNING = "O CPF completo é um dado pessoal. Use só para a portaria ou a segurança do evento. O pedido fica registrado.";
const pick = (on: boolean) => cn("rounded-xl border-2 px-3 py-2 text-left text-sm font-semibold transition", on ? "border-primary bg-primary-soft" : "border-border bg-card");

function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

function Attendance() {
  const { id } = Route.useParams();
  const { data: me } = useMe();
  const job = useQuery(jobQuery(id));
  const roles = useQuery({
    queryKey: ["job-role-labels", id],
    queryFn: async () => {
      const { data, error } = await supabase.from("job_roles").select("id, label").eq("job_id", id).order("label");
      if (error) throw error;
      return data;
    },
  });
  const [sector, setSector] = useState("all");
  const [fullCpf, setFullCpf] = useState(false);
  const [askFull, setAskFull] = useState(false);
  const [perSector, setPerSector] = useState(true);
  const [opts, setOpts] = useState<SheetOptions>({ columns: "cpf", times: true, method: true, signature: true });
  // The CPF only matters when its column is on the sheet: without it, the full CPF is never requested.
  const wantFull = fullCpf && opts.columns === "cpf";

  // Each request for the full CPF is recorded, so this list is fetched once per choice and never refetched on its own.
  const list = useQuery({
    queryKey: ["attendance", id, sector, wantFull],
    staleTime: Infinity, gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false, retry: false,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("attendance_list", { _job: id, ...(sector !== "all" ? { _job_role: sector } : {}), _full_cpf: wantFull });
      if (error) throw error;
      return data as AttendanceRow[];
    },
  });

  const rows = list.data ?? [];
  const sectorLabel = sector === "all" ? "Todos os setores" : roles.data?.find((r) => r.id === sector)?.label ?? "Setor";
  const sheets = attendanceSheets(rows, sector === "all" && perSector, sectorLabel);
  const cols = attendanceColumns(opts);
  const [generatedAt] = useState(() => new Date());
  const stamp = `${generatedAt.toLocaleDateString("pt-BR")} às ${fmtTime(generatedAt)}`;
  const company = (me?.company ?? null) as { name: string; logo_url: string | null } | null;
  const j = job.data;

  function downloadCsv() {
    const name = (j?.title ?? "evento").normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase();
    downloadBlob(new Blob([attendanceCsv(sheets, opts, fmtTime)], { type: "text/csv;charset=utf-8" }), `lista-de-presenca-${name || "evento"}.csv`);
  }

  return (
    <div className="space-y-5 print:space-y-0">
      <div className="space-y-5 print:hidden">
        <Link to="/contratante/vagas/$id" params={{ id }} className="inline-flex items-center gap-1 text-sm font-semibold text-primary"><ArrowLeft className="size-4" /> Voltar para a vaga</Link>
        <PageHeader title="Lista de presença" subtitle={j ? `${j.title} · ${fmtShift(j.starts_at, j.ends_at)}` : "Para imprimir ou baixar em planilha"}
          action={
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={downloadCsv} disabled={!rows.length}><Download /> Baixar planilha</Button>
              <Button variant="cta" onClick={() => window.print()} disabled={!rows.length}><Printer /> Imprimir</Button>
            </div>
          } />
      </div>

      <div className="grid gap-6 lg:grid-cols-[280px_minmax(0,1fr)] print:block">
        <aside className="space-y-5 self-start rounded-2xl border bg-card p-4 shadow-card print:hidden">
          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-extrabold">Setor</legend>
            <select aria-label="Setor" value={sector} onChange={(e) => setSector(e.target.value)} className="h-10 w-full rounded-xl border border-input bg-card px-3 text-sm">
              <option value="all">Todos</option>
              {(roles.data ?? []).map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}
            </select>
            {sector === "all" && (
              <label className="flex items-center gap-2 pt-1 text-sm">
                <Checkbox checked={perSector} onCheckedChange={(v) => setPerSector(v === true)} /> Uma folha por setor
              </label>
            )}
          </fieldset>

          <fieldset>
            <legend className="mb-2 text-sm font-extrabold">Colunas</legend>
            <div className="grid gap-2">
              <button type="button" aria-pressed={opts.columns === "cpf"} className={pick(opts.columns === "cpf")} onClick={() => setOpts({ ...opts, columns: "cpf" })}>Nome e CPF</button>
              <button type="button" aria-pressed={opts.columns === "cargo"} className={pick(opts.columns === "cargo")} onClick={() => setOpts({ ...opts, columns: "cargo" })}>Nome e cargo</button>
            </div>
          </fieldset>

          {opts.columns === "cpf" && (
            <fieldset>
              <legend className="mb-2 text-sm font-extrabold">CPF</legend>
              <div className="grid gap-2">
                <button type="button" aria-pressed={!fullCpf} className={pick(!fullCpf)} onClick={() => setFullCpf(false)}>Mascarado</button>
                <button type="button" aria-pressed={fullCpf} className={pick(fullCpf)} onClick={() => { if (!fullCpf) setAskFull(true); }}>Completo</button>
              </div>
              {fullCpf && <p className="mt-2 rounded-lg bg-cta-soft px-3 py-2 text-xs font-semibold text-cta-ink">{FULL_CPF_WARNING}</p>}
            </fieldset>
          )}

          <fieldset className="space-y-2">
            <legend className="mb-2 text-sm font-extrabold">Mostrar na folha</legend>
            <label className="flex items-center gap-2 text-sm"><Checkbox checked={opts.times} onCheckedChange={(v) => setOpts({ ...opts, times: v === true })} /> Horários de entrada e saída</label>
            <label className="flex items-center gap-2 text-sm"><Checkbox checked={opts.method} onCheckedChange={(v) => setOpts({ ...opts, method: v === true })} /> Como entrou (celular, QR, portaria)</label>
            <label className="flex items-center gap-2 text-sm"><Checkbox checked={opts.signature} onCheckedChange={(v) => setOpts({ ...opts, signature: v === true })} /> Coluna para assinatura</label>
          </fieldset>
        </aside>

        <div className="min-w-0 space-y-6 print:space-y-0">
          {list.isLoading || job.isLoading ? <Spinner /> : list.isError ? (
            <p role="alert" className="rounded-xl bg-destructive-soft px-4 py-3 text-sm text-destructive">
              Não foi possível montar a lista. {errMsg(list.error)} <Button variant="ghost" size="sm" onClick={() => void list.refetch()}>Tentar novamente</Button>
            </p>
          ) : !sheets.length ? (
            <EmptyState icon={Users} title="Ninguém contratado neste setor" text="Quando você contratar a equipe, as pessoas aparecem na lista." />
          ) : sheets.map((s, n) => (
            <section key={s.sector} data-testid="attendance-sheet" aria-label={`Folha ${s.sector}`}
              className={cn("mx-auto w-full max-w-[210mm] overflow-x-auto rounded-sm border bg-paper p-[10mm] text-paper-ink shadow-card lg:min-h-[297mm]",
                "print:min-h-0 print:max-w-none print:overflow-visible print:rounded-none print:border-0 print:p-0 print:shadow-none", n < sheets.length - 1 && "print:break-after-page")}>
              <header className="flex items-center gap-4 border-b-2 border-paper-ink pb-3">
                <CompanyLogo name={company?.name ?? "Empresa"} path={company?.logo_url} size="md" />
                <div className="min-w-0">
                  <div className="text-xs font-semibold uppercase tracking-wide">{company?.name ?? ""} · Lista de presença</div>
                  <h2 className="truncate text-xl font-extrabold">{j?.title ?? "Evento"}</h2>
                  <div className="text-sm">{j ? fmtShift(j.starts_at, j.ends_at) : ""} · Setor: <strong>{s.sector}</strong></div>
                </div>
              </header>
              <table className="mt-4 w-full border-collapse text-sm">
                <thead>
                  <tr>
                    {cols.map((c) => (
                      <th key={c.key} scope="col" className={cn("border border-paper-ink/60 px-2 py-1.5 text-left text-xs font-extrabold uppercase", c.key === "n" && "w-10 text-center", c.key === "signature" && "w-[32%]")}>{c.label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {s.rows.map((r, i) => (
                    <tr key={r.booking_id} className="break-inside-avoid">
                      {cols.map((c) => (
                        <td key={c.key} className={cn("border border-paper-ink/60 px-2", opts.signature ? "py-3" : "py-1.5", c.key === "n" && "text-center", (c.key === "cpf" || c.key === "entry" || c.key === "exit") && "whitespace-nowrap tabular-nums")}>
                          {attendanceCell(r, c.key, i, fmtTime)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              <footer className="mt-4 text-xs">Gerada pelo GiraJob em {stamp} · {s.rows.length} {s.rows.length === 1 ? "pessoa" : "pessoas"}</footer>
            </section>
          ))}
        </div>
      </div>

      <AlertDialog open={askFull} onOpenChange={setAskFull}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Mostrar o CPF completo?</AlertDialogTitle>
            <AlertDialogDescription>{FULL_CPF_WARNING}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Manter mascarado</AlertDialogCancel>
            <AlertDialogAction onClick={() => setFullCpf(true)}>Mostrar CPF completo</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

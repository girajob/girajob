import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, Printer } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/gj";
import { fmtDate, fmtTime } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/portaria/$job_/lista")({
  component: PrintList,
});

const METHOD: Record<string, string> = { qr: "QR", codigo: "Código", portaria: "Portaria", celular: "Celular", rosto: "Rosto" };

/** Printable attendance list for the gate: CPF always masked here. */
function PrintList() {
  const { job } = Route.useParams();
  const ev = useQuery({
    queryKey: ["portaria-events"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("portaria_events");
      if (error) throw error;
      return data;
    },
  });
  const list = useQuery({
    queryKey: ["portaria-attendance", job],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("attendance_list", { _job: job });
      if (error) throw error;
      return data;
    },
  });
  if (list.isLoading || ev.isLoading) return <Spinner />;
  if (list.isError) return <p role="alert" className="text-sm text-destructive">Você não tem acesso a esta lista.</p>;
  const e = ev.data?.find((x) => x.job_id === job);
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 print:hidden">
        <Link to="/portaria/$job" params={{ job }} aria-label="Voltar" className="grid size-10 place-items-center rounded-xl hover:bg-muted"><ArrowLeft className="size-5" /></Link>
        <Button variant="cta" className="ml-auto" onClick={() => window.print()}><Printer /> Imprimir</Button>
      </div>
      <header>
        <p className="text-sm text-muted-foreground">{e?.company}</p>
        <h1 className="text-2xl font-extrabold">Lista de presença · {e?.title}</h1>
        {e && <p className="text-sm">{fmtDate(e.starts_at)} · {fmtTime(e.starts_at)} às {fmtTime(e.ends_at)}{e.venue ? ` · ${e.venue}` : ""}</p>}
      </header>
      <table className="w-full border-collapse text-sm">
        <thead><tr className="border-b-2 border-foreground text-left">
          <th className="py-2 pr-2">#</th><th className="py-2 pr-2">Nome</th><th className="py-2 pr-2">Função</th><th className="py-2 pr-2">CPF</th><th className="py-2 pr-2">Entrada</th><th className="py-2 pr-2">Saída</th><th className="py-2">Assinatura</th>
        </tr></thead>
        <tbody>
          {(list.data ?? []).map((r, i) => (
            <tr key={r.booking_id} className="border-b break-inside-avoid">
              <td className="py-3 pr-2">{i + 1}</td>
              <td className="py-3 pr-2 font-semibold">{r.name}</td>
              <td className="py-3 pr-2">{r.role_label ?? "—"}</td>
              <td className="py-3 pr-2 font-mono text-xs">{r.cpf}</td>
              <td className="py-3 pr-2">{r.entry_at ? `${fmtTime(r.entry_at)} ${r.entry_method ? `(${METHOD[r.entry_method] ?? r.entry_method})` : ""}` : "____:____"}</td>
              <td className="py-3 pr-2">{r.exit_at ? fmtTime(r.exit_at) : "____:____"}</td>
              <td className="w-40 py-3"><span className="block border-b border-foreground/60">&nbsp;</span></td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-xs text-muted-foreground">CPF mascarado. Gerado pelo GiraJob em {new Date().toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" })}.</p>
    </div>
  );
}

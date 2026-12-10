import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, Ban, MessageSquareWarning, Search, Sparkles, Users } from "lucide-react";
import { Input } from "@/components/ui/input";
import { IncidentDialog } from "@/components/incidents";
import { BlockProfessionalDialog } from "@/components/block-professional";
import { useCan } from "@/lib/session";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { EmptyState, PageHeader, Spinner } from "@/components/gj";
import { Stars } from "@/components/stars";
import { jobQuery } from "@/lib/pro-queries";
import { reviewBoardQuery } from "@/lib/team-queries";
import { initials, reviewWindow } from "@/lib/team";
import { errMsg, fmtShift } from "@/lib/format";

export const Route = createFileRoute("/_authenticated/contratante/vagas/$id_/avaliar")({
  head: () => ({ meta: [{ title: "Avaliar equipe — GiraJob" }, { name: "description", content: "Dê estrelas a quem trabalhou no seu evento e guarde os melhores na sua equipe." }, { property: "og:title", content: "Avaliar equipe — GiraJob" }, { property: "og:description", content: "Avaliação da equipe depois do evento." }, { property: "og:type", content: "website" }, { name: "twitter:card", content: "summary" }] }),
  component: ReviewTeam,
});

const plain = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

function ReviewTeam() {
  const { id } = Route.useParams();
  const qc = useQueryClient();
  const job = useQuery(jobQuery(id));
  const board = useQuery(reviewBoardQuery(id));
  const [ratings, setRatings] = useState<Record<string, number>>({});
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<{ booking: string; name: string } | null>(null);
  const [search, setSearch] = useState("");
  const [blocking, setBlocking] = useState<{ pro: string; name: string } | null>(null);
  const canOcc = useCan("ocorrencias"), canVagas = useCan("vagas");

  if (job.isLoading || board.isLoading) return <Spinner />;
  const j = job.data;
  if (!j || board.isError) return <EmptyState icon={Users} title="Vaga não encontrada" />;
  const rows = board.data ?? [];
  // Each person opens when they leave (or at the end) and closes 7 days later; people who never entered are not reviewed.
  const rowState = (r: (typeof rows)[number]) => (r.checked_in ? reviewWindow(r.opens_at ?? r.ends_at) : "none");
  const pending = rows.filter((r) => r.my_rating == null && rowState(r) === "open");
  const state = pending.length || rows.some((r) => rowState(r) === "open") ? "open"
    : rows.some((r) => rowState(r) === "early") ? "early" : rows.some((r) => r.checked_in) ? "closed" : "none";
  const chosen = pending.filter((r) => (ratings[r.booking_id] ?? 0) > 0);

  async function send() {
    setBusy(true);
    let ok = 0; let fail = "";
    for (const r of chosen) {
      const { error } = await supabase.rpc("submit_review", { _booking: r.booking_id, _rating: ratings[r.booking_id] ?? 0 });
      if (error) fail = errMsg(error); else ok++;
    }
    setBusy(false);
    if (ok) toast.success(ok === 1 ? "1 avaliação enviada" : `${ok} avaliações enviadas`);
    if (fail) toast.error(fail);
    setRatings({});
    qc.invalidateQueries({ queryKey: ["review-board", id] });
  }
  async function toggleTeam(professionalId: string, on: boolean) {
    if (!j) return;
    const { error } = on
      ? await supabase.from("company_favorites").insert({ company_id: j.company_id, professional_id: professionalId })
      : await supabase.from("company_favorites").delete().eq("company_id", j.company_id).eq("professional_id", professionalId);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success(on ? "Adicionado à Minha equipe" : "Removido da Minha equipe");
    qc.invalidateQueries({ queryKey: ["review-board", id] });
    qc.invalidateQueries({ queryKey: ["my-team"] });
  }

  return (
    <div className="space-y-5">
      <Button asChild variant="ghost" size="sm"><Link to="/contratante/vagas/$id" params={{ id }}><ArrowLeft /> Voltar para a vaga</Link></Button>
      <PageHeader title="Avaliar equipe" subtitle={`${j.title} · ${fmtShift(j.starts_at, j.ends_at)}`} />
      {state === "early" && <p className="rounded-2xl bg-muted p-4 text-sm font-semibold">A avaliação de cada pessoa abre quando ela sai ou no fim do evento.</p>}
      {state === "none" && rows.length > 0 && <p className="rounded-2xl bg-muted p-4 text-sm font-semibold">Ninguém registrou entrada neste evento: só quem entrou pode ser avaliado.</p>}
      {state === "closed" && <p className="rounded-2xl bg-muted p-4 text-sm font-semibold">O prazo de 7 dias para avaliar este evento terminou.</p>}
      {!rows.length ? <EmptyState icon={Users} title="Ninguém trabalhou neste evento" /> : (
        <>
          {state === "open" && pending.length > 0 && (
            <Button variant="secondary" disabled={busy} onClick={() => setRatings(Object.fromEntries(pending.map((r) => [r.booking_id, 5])))}>
              <Sparkles /> Dar 5 estrelas para todos
            </Button>
          )}
          {rows.length > 6 && (
            <div className="relative">
              <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
              <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar pelo nome" aria-label="Buscar pelo nome" className="pl-9" />
            </div>
          )}
          <ul className="space-y-3">
            {rows.filter((r) => !search.trim() || plain(r.full_name ?? "").includes(plain(search))).map((r) => (
              <li key={r.booking_id} className="rounded-2xl border bg-card p-4 shadow-card">
                <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3">
                  <div className="grid size-12 shrink-0 place-items-center rounded-2xl bg-primary-soft font-display text-lg font-extrabold text-primary">{initials(r.full_name)}</div>
                  <div className="min-w-0">
                    <div className="truncate font-bold">{r.full_name}</div>
                    <div className="text-sm text-muted-foreground">{r.role_label ?? "Sem cargo"}{r.checked_in ? "" : " · não entrou"}</div>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-3 border-t pt-3">
                  {r.my_rating != null ? <Stars value={r.my_rating} label={`Nota da empresa para ${r.full_name}`} />
                    : rowState(r) === "early" ? <span className="text-sm text-muted-foreground">Abre quando a pessoa sair</span>
                    : rowState(r) === "none" ? <span className="text-sm text-muted-foreground">Não entrou: sem avaliação</span>
                    : rowState(r) === "open" ? <Stars value={ratings[r.booking_id] ?? 0} onChange={(v) => setRatings((cur) => ({ ...cur, [r.booking_id]: v }))} label={`Nota para ${r.full_name}`} />
                    : <span className="text-sm text-muted-foreground">Sem avaliação</span>}
                  <label className="flex items-center gap-2 text-sm font-semibold">
                    <Switch checked={r.in_team} onCheckedChange={(on) => void toggleTeam(r.professional_id, on)} aria-label={`Minha equipe: ${r.full_name}`} />
                    + Minha equipe
                  </label>
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  {canOcc && <Button size="sm" variant="ghost" onClick={() => setReport({ booking: r.booking_id, name: r.full_name ?? "a pessoa" })}><MessageSquareWarning /> Ocorrência ou elogio</Button>}
                  {canVagas && <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setBlocking({ pro: r.professional_id, name: r.full_name ?? "Profissional" })}><Ban /> Não trabalhar mais</Button>}
                </div>
              </li>
            ))}
          </ul>
          {report && <IncidentDialog bookingId={report.booking} about={report.name} onClose={() => setReport(null)} />}
          {blocking && <BlockProfessionalDialog companyId={j.company_id} professionalId={blocking.pro} name={blocking.name} onClose={() => setBlocking(null)} />}
          {state === "open" && pending.length > 0 && (
            <Button variant="cta" size="lg" className="w-full sm:w-auto" disabled={busy || !chosen.length} onClick={send}>
              {chosen.length ? `Enviar ${chosen.length} ${chosen.length === 1 ? "avaliação" : "avaliações"}` : "Enviar avaliações"}
            </Button>
          )}
        </>
      )}
    </div>
  );
}

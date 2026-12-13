import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FileText, GraduationCap, Link2, PlayCircle, Plus } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader, Spinner } from "@/components/gj";
import { useMe } from "@/lib/session";
import { type TrainingKind } from "@/lib/training";
import { MaterialDialog, type TrainingMaterial } from "@/components/training-material-dialog";

export const Route = createFileRoute("/_authenticated/contratante/treinamentos")({
  head: () => ({ meta: [{ title: "Treinamentos — GiraJob" }] }),
  component: Trainings,
});

type Material = TrainingMaterial & { people: number; acknowledged: number };
const ICON = { pdf: FileText, video: PlayCircle, link: Link2 } as const;

function Trainings() {
  const { data: me } = useMe();
  const company = (me?.company as { id?: string } | null)?.id ?? "";
  const [editing, setEditing] = useState<Material | "new" | null>(null);
  const q = useQuery({
    queryKey: ["training-materials", company],
    enabled: !!company,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("company_training_materials", { _company: company });
      if (error) throw error;
      return (data ?? []) as Material[];
    },
  });
  return (
    <div className="space-y-5">
      <PageHeader title="Treinamentos" subtitle="PDFs, vídeos e links que a equipe contratada recebe antes do evento. Ligue cada material às funções: todo evento com a função já leva o material."
        action={<Button variant="cta" onClick={() => setEditing("new")}><Plus /> Novo material</Button>} />
      {q.isLoading ? <Spinner /> : !q.data?.length ? (
        <EmptyState mascot icon={GraduationCap} title="Nenhum material ainda" text="Ex.: “Sistema de caixa: como vender e dar troco” para Caixa, ou “Postos e procedimentos” para Segurança." />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {q.data.map((m) => {
            const Icon = ICON[m.kind as TrainingKind] ?? FileText;
            return (
              <li key={m.id} className="rounded-2xl border bg-card p-4 shadow-card">
                <div className="flex items-start gap-3">
                  <Icon className="mt-0.5 size-6 shrink-0 text-primary" />
                  <div className="min-w-0 flex-1">
                    <p className="font-bold">{m.title}</p>
                    {m.description && <p className="text-sm text-muted-foreground">{m.description}</p>}
                    <p className="mt-1 text-xs font-semibold">{m.category_names.length ? m.category_names.join(", ") : "Todas as funções"}</p>
                    <p className="text-xs text-muted-foreground">{m.acknowledged} de {m.people} {m.people === 1 ? "pessoa marcou" : "pessoas marcaram"} ciente</p>
                  </div>
                </div>
                <Button size="sm" variant="outline" className="mt-3" onClick={() => setEditing(m)}>Editar</Button>
              </li>
            );
          })}
        </ul>
      )}
      {editing && company && <MaterialDialog company={company} material={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}


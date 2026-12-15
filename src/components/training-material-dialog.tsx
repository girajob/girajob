import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import type { Database } from "@/integrations/supabase/types";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { errMsg } from "@/lib/format";
import { trainingFilePath, trainingFileProblem, trainingLinkProblem, type TrainingKind } from "@/lib/training";
import { cn } from "@/lib/utils";

export type TrainingMaterial = { id: string; title: string; description: string | null; kind: string; file_path: string | null; url: string | null; categories: string[]; category_names: string[] };
const KIND_LABEL: Record<TrainingKind, string> = { pdf: "PDF", video: "Vídeo (arquivo)", link: "Link (YouTube, Drive…)" };

// PostgreSQL accepts null for these optional fields; generated RPC types omit that possibility.
type SaveTrainingArgs = Omit<Database["public"]["Functions"]["save_training_material"]["Args"], "_description" | "_file_path" | "_url" | "_job"> & {
  _description: string | null;
  _file_path: string | null;
  _url: string | null;
  _job: string | null;
};
const trainingRpc = supabase.rpc.bind(supabase) as unknown as (
  name: "save_training_material", args: SaveTrainingArgs,
) => ReturnType<typeof supabase.rpc<"save_training_material">>;

/** Create or edit a training material: for functions (company library) or attached to one job (jobId). */
export function MaterialDialog({ company, material, jobId, onClose }: { company: string; material: TrainingMaterial | null; jobId?: string; onClose: () => void }) {
  const qc = useQueryClient();
  const [title, setTitle] = useState(material?.title ?? "");
  const [description, setDescription] = useState(material?.description ?? "");
  const [kind, setKind] = useState<TrainingKind>((material?.kind as TrainingKind) ?? "pdf");
  const [url, setUrl] = useState(material?.url ?? "");
  const [file, setFile] = useState<File | null>(null);
  const [cats, setCats] = useState<Set<string>>(new Set(material?.categories ?? []));
  const [busy, setBusy] = useState(false);
  const categories = useQuery({
    queryKey: ["categories-active"],
    queryFn: async () => {
      const { data, error } = await supabase.from("professional_categories").select("id, name").eq("active", true).order("name");
      if (error) throw error;
      return data ?? [];
    },
  });

  async function save() {
    if (title.trim().length < 3) { toast.error("Dê um título ao material"); return; }
    let path = material?.kind === kind ? material?.file_path ?? null : null;
    const id = material?.id ?? crypto.randomUUID();
    if (kind === "link") {
      const p = trainingLinkProblem(url); if (p) { toast.error(p); return; }
    } else if (file) {
      const p = trainingFileProblem(kind, file); if (p) { toast.error(p); return; }
    } else if (!path) { toast.error(kind === "pdf" ? "Escolha o PDF" : "Escolha o vídeo"); return; }
    setBusy(true);
    try {
      if (kind !== "link" && file) {
        const { data: u } = await supabase.auth.getUser();
        if (!u.user) throw new Error("Entre na sua conta de novo");
        path = trainingFilePath(u.user.id, id, file.name);
        const { error: up } = await supabase.storage.from("documents").upload(path, file, { contentType: file.type, upsert: false });
        if (up) throw up;
      }
      const { error } = await trainingRpc("save_training_material", {
        _id: material ? material.id : id, _company: company, _title: title.trim(), _description: description.trim() || null,
        _kind: kind, _file_path: kind === "link" ? null : path, _url: kind === "link" ? url.trim() : null, _categories: [...cats], _job: jobId ?? null,
      });
      if (error) throw error;
      toast.success(jobId ? "Arquivo anexado. Quem está contratado nesta vaga recebe o aviso agora." : "Material salvo. Quem for contratado para essas funções vai receber.");
      void qc.invalidateQueries({ queryKey: ["training-materials"] });
      void qc.invalidateQueries({ queryKey: ["job-training-materials"] });
      void qc.invalidateQueries({ queryKey: ["job-training-status"] });
      onClose();
    } catch (e) { toast.error(errMsg(e)); } finally { setBusy(false); }
  }
  async function archive() {
    if (!material) return;
    const { error } = await supabase.rpc("archive_training_material", { _id: material.id });
    if (error) { toast.error(errMsg(error)); return; }
    toast.success("Material removido dos próximos eventos");
    void qc.invalidateQueries({ queryKey: ["training-materials"] });
    void qc.invalidateQueries({ queryKey: ["job-training-materials"] });
    onClose();
  }

  return (
    <Dialog open onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{material ? "Editar material" : jobId ? "Anexar arquivo nesta vaga" : "Novo material de treinamento"}</DialogTitle>
          <DialogDescription>Quem for contratado recebe um aviso para ler antes do evento e marca “Li e estou ciente” ou manda uma dúvida.</DialogDescription>
        </DialogHeader>
        <label className="block space-y-1 text-sm font-semibold">Título<Input maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Ex.: Sistema de caixa: como vender e dar troco" /></label>
        <label className="block space-y-1 text-sm font-semibold">Descrição <span className="font-normal text-muted-foreground">(opcional)</span><Textarea rows={2} maxLength={300} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
        <div role="radiogroup" aria-label="Tipo" className="flex flex-wrap gap-2">
          {(Object.keys(KIND_LABEL) as TrainingKind[]).map((k) => (
            <button key={k} type="button" role="radio" aria-checked={kind === k} onClick={() => setKind(k)}
              className={cn("rounded-xl border-2 px-3 py-1.5 text-sm font-semibold", kind === k ? "border-primary bg-primary-soft/40" : "border-border")}>{KIND_LABEL[k]}</button>
          ))}
        </div>
        {kind === "link" ? (
          <label className="block space-y-1 text-sm font-semibold">Link<Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://youtu.be/… (deixe o vídeo como não listado)" /></label>
        ) : (
          <label className="block space-y-1 text-sm font-semibold">{kind === "pdf" ? "Arquivo PDF (até 20 MB)" : "Vídeo MP4, WEBM ou MOV (até 50 MB)"}
            <Input type="file" accept={kind === "pdf" ? "application/pdf" : "video/mp4,video/webm,video/quicktime"} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            {material?.file_path && material.kind === kind && !file && <span className="block text-xs font-normal text-muted-foreground">Arquivo atual mantido. Escolha outro para trocar.</span>}
          </label>
        )}
        <div className="space-y-1">
          <p className="text-sm font-semibold">{jobId ? "Para quais funções desta vaga" : "Para quais funções"}</p>
          <div className="flex flex-wrap gap-1.5">
            {(categories.data ?? []).map((c) => (
              <button key={c.id} type="button" aria-pressed={cats.has(c.id)} onClick={() => setCats((s) => { const n = new Set(s); if (n.has(c.id)) n.delete(c.id); else n.add(c.id); return n; })}
                className={cn("rounded-full border px-3 py-1 text-xs font-semibold", cats.has(c.id) ? "border-primary bg-primary text-primary-foreground" : "border-border")}>{c.name}</button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">{cats.size ? `Vai para quem for contratado como ${[...cats].map((id) => categories.data?.find((c) => c.id === id)?.name).filter(Boolean).join(", ")}.` : (jobId ? "Sem função marcada: vai para todo mundo contratado nesta vaga." : "Sem função marcada: vai para todo mundo contratado pela empresa.")}</p>
        </div>
        <DialogFooter className="flex-wrap gap-2">
          {material && <Button variant="ghost" className="text-destructive" disabled={busy} onClick={() => void archive()}>Remover</Button>}
          <Button variant="ghost" disabled={busy} onClick={onClose}>Voltar</Button>
          <Button variant="cta" disabled={busy} onClick={() => void save()}>{busy ? "Salvando…" : "Salvar"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

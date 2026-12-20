import { useQuery } from "@tanstack/react-query";
import { FileText } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { ownDomainFileUrl } from "@/lib/file-link";
import { FileViewer } from "@/components/file-viewer";

type Doc = { name: string; url: string; image: boolean };

/** Admin: the ID documents a worker uploaded in the sign-up (private 'documents' bucket, <uid>/documento-…). */
export function ProDocuments({ professionalId }: { professionalId: string }) {
  const q = useQuery({
    queryKey: ["admin-pro-documents", professionalId],
    staleTime: 4 * 60_000,
    queryFn: async (): Promise<Doc[]> => {
      const { data, error } = await supabase.storage.from("documents").list(professionalId, { search: "documento-", sortBy: { column: "created_at", order: "desc" }, limit: 6 });
      if (error) throw error;
      const files = (data ?? []).filter((f) => f.name.startsWith("documento-"));
      const out: Doc[] = [];
      for (const f of files) {
        const { data: s } = await supabase.storage.from("documents").createSignedUrl(`${professionalId}/${f.name}`, 300);
        if (s?.signedUrl) out.push({ name: f.name, url: ownDomainFileUrl(s.signedUrl), image: !/\.pdf$/i.test(f.name) });
      }
      return out;
    },
  });
  if (q.isLoading) return <p className="text-sm text-muted-foreground">Carregando documento…</p>;
  if (q.isError) return <p className="text-sm text-destructive">Não foi possível abrir o documento.</p>;
  const docs = q.data ?? [];
  if (!docs.length) return <p className="rounded-xl bg-cta-soft p-2 text-sm font-semibold text-cta-ink">Nenhum documento enviado.</p>;
  return (
    <div className="flex flex-wrap gap-2">
      {docs.map((d) => (
        <FileViewer key={d.name} url={d.url} pdf={!d.image} title="Documento" className="block overflow-hidden rounded-xl border bg-muted">
          {d.image
            ? <img src={d.url} alt="Documento enviado" className="h-28 w-40 object-cover" />
            : <span className="flex h-28 w-40 flex-col items-center justify-center gap-1 text-sm font-semibold text-primary"><FileText className="size-6" /> Abrir PDF</span>}
        </FileViewer>
      ))}
    </div>
  );
}

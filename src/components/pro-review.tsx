import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Stars } from "@/components/stars";
import { errMsg } from "@/lib/format";
import { REVIEW_TAGS } from "@/lib/team";
import { cn } from "@/lib/utils";

/** "Como foi trabalhar no <evento>?" in the agenda, for a job that ended up to 7 days ago. */
export function ProReview({ bookingId, jobTitle, rated }: { bookingId: string; jobTitle: string; rated: number | null }) {
  const qc = useQueryClient();
  const [rating, setRating] = useState(0);
  const [tags, setTags] = useState<string[]>([]);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);

  if (rated) {
    return <div className="mt-3 flex flex-wrap items-center gap-2 border-t pt-3 text-sm"><span className="font-semibold">Você avaliou a empresa</span><Stars value={rated} label="Nota que você deu para a empresa" size="sm" /></div>;
  }
  async function send() {
    setBusy(true);
    const text = comment.trim();
    const { error } = await supabase.rpc("submit_review", { _booking: bookingId, _rating: rating, _tags: tags, ...(text ? { _comment: text } : {}) });
    setBusy(false);
    if (error) { toast.error(errMsg(error)); return; }
    toast.success("Avaliação enviada. Obrigado!");
    qc.invalidateQueries({ queryKey: ["my-reviews"] });
  }
  return (
    <div className="mt-3 space-y-3 rounded-2xl bg-cta-soft p-4">
      <p className="font-bold text-cta-ink">Como foi trabalhar no {jobTitle}?</p>
      <Stars value={rating} onChange={setRating} label={`Nota para ${jobTitle}`} size="lg" />
      <div className="flex flex-wrap gap-2">
        {REVIEW_TAGS.map((tag) => {
          const on = tags.includes(tag);
          return (
            <button key={tag} type="button" aria-pressed={on} onClick={() => setTags((cur) => on ? cur.filter((t) => t !== tag) : [...cur, tag])}
              className={cn("rounded-full border px-3 py-1.5 text-sm font-semibold transition-colors", on ? "border-primary bg-primary text-primary-foreground" : "bg-card")}>
              {tag}
            </button>
          );
        })}
      </div>
      <Textarea value={comment} onChange={(e) => setComment(e.target.value)} maxLength={1000} rows={2} aria-label="Comentário (opcional)" placeholder="Comentário (opcional)" className="bg-card" />
      <Button variant="cta" disabled={busy || rating === 0} onClick={send}>Enviar avaliação</Button>
    </div>
  );
}

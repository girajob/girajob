import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { errMsg } from "@/lib/format";
import { cn } from "@/lib/utils";

const OPTIONS = [
  { id: "qr", label: "QR do trabalhador", hint: "A portaria lê o QR e confere a foto" },
  { id: "codigo", label: "Código de 6 números", hint: "Quando o QR não abre" },
  { id: "rosto", label: "Reconhecimento facial", hint: "A câmera da portaria reconhece quem cadastrou o rosto" },
] as const;

/** Per event: which ways of entering the gate accepts. Manual entry with document is always available. */
export function CheckinMethods({ jobId, methods, gate }: { jobId: string; methods: string[]; gate: boolean }) {
  const qc = useQueryClient();
  const [on, setOn] = useState<string[]>(methods);
  const [gateOn, setGateOn] = useState(gate);
  // Face entry is offered only to companies the GiraJob admin turned it on for.
  const face = useQuery({
    queryKey: ["job-face-enabled", jobId],
    queryFn: async () => {
      const { data } = await supabase.rpc("job_face_enabled", { _job: jobId });
      return data === true;
    },
  });
  const options = OPTIONS.filter((o) => o.id !== "rosto" || face.data);
  async function flipGate() {
    const next = !gateOn;
    setGateOn(next);
    const { error } = await supabase.from("jobs").update({ gate_validation: next }).eq("id", jobId);
    if (error) { setGateOn(!next); toast.error(errMsg(error)); return; }
    void qc.invalidateQueries({ queryKey: ["job", jobId] });
  }
  async function flip(id: string) {
    const next = on.includes(id) ? on.filter((m) => m !== id) : [...on, id];
    setOn(next);
    const { error } = await supabase.from("jobs").update({ checkin_methods: next }).eq("id", jobId);
    if (error) { setOn(on); toast.error(errMsg(error)); return; }
    void qc.invalidateQueries({ queryKey: ["job", jobId] });
  }
  return (
    <section className="rounded-2xl border bg-card p-4 shadow-card">
      <h2 className="font-bold">Formas de entrada neste evento</h2>
      <label className={cn("mt-2 flex cursor-pointer items-start gap-3 rounded-xl border-2 p-3", gateOn ? "border-primary bg-primary-soft" : "border-border")}>
        <input type="checkbox" className="mt-0.5 size-5 accent-[#5b12e0]" checked={gateOn} onChange={() => void flipGate()} />
        <span className="text-sm"><strong className="block">A portaria valida a entrada</strong>
          <span className="text-muted-foreground">{gateOn ? "O \"Cheguei\" do celular só marca a chegada (e o horário, para o atraso). A entrada para trabalhar é confirmada na portaria." : "Sem portaria: o \"Cheguei\" do celular já vale como entrada."}</span></span>
      </label>
      <p className="text-sm text-muted-foreground">Entrada manual com RG ou CNH fica sempre disponível para a portaria.</p>
      <div className={cn("mt-3 grid gap-2", options.length === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
        {options.map((o) => {
          const active = on.includes(o.id);
          return (
            <label key={o.id} className={cn("flex min-h-14 cursor-pointer items-start gap-3 rounded-xl border-2 p-3", active ? "border-primary bg-primary-soft" : "border-border")}>
              <input type="checkbox" className="mt-0.5 size-5 accent-[#5b12e0]" checked={active} onChange={() => void flip(o.id)} />
              <span className="text-sm"><strong className="block">{o.label}</strong><span className="text-muted-foreground">{o.hint}</span></span>
            </label>
          );
        })}
      </div>
    </section>
  );
}

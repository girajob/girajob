import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/gj";
import { validDeadline } from "@/lib/presence";
import { errMsg } from "@/lib/format";

const KEYS = ["confirmacao_horas_antes", "reserva_minutos", "entrada_horas_antes", "recado_sem_resposta_min", "whatsapp_recado_normal_min", "whatsapp_recado_urgente_min"] as const;
type Key = (typeof KEYS)[number];
const DEFAULTS: Record<Key, number> = { confirmacao_horas_antes: 2, reserva_minutos: 30, entrada_horas_antes: 3, recado_sem_resposta_min: 5, whatsapp_recado_normal_min: 30, whatsapp_recado_urgente_min: 5 };

/** Admin-only deadlines for the day-before confirmation and the reserve call. */
export function PresenceDeadlines() {
  const qc = useQueryClient();
  const [draft, setDraft] = useState<Record<Key, string>>({ confirmacao_horas_antes: "", reserva_minutos: "", entrada_horas_antes: "", recado_sem_resposta_min: "", whatsapp_recado_normal_min: "", whatsapp_recado_urgente_min: "" });
  const q = useQuery({
    queryKey: ["presence-deadlines"],
    queryFn: async () => {
      const { data, error } = await supabase.from("platform_settings").select("key, value").in("key", [...KEYS]);
      if (error) throw error;
      const current = { ...DEFAULTS };
      for (const row of data ?? []) {
        const n = Number(row.value);
        if ((KEYS as readonly string[]).includes(row.key) && Number.isFinite(n) && n > 0) current[row.key as Key] = n;
      }
      return current;
    },
  });
  async function save(key: Key) {
    const value = validDeadline(key, draft[key]);
    if (value == null) { toast.error(key === "reserva_minutos" ? "Informe de 5 a 240 minutos" : key === "entrada_horas_antes" ? "Informe de 1 a 24 horas" : key === "whatsapp_recado_normal_min" ? "Informe de 5 a 720 minutos" : key.startsWith("recado") || key.startsWith("whatsapp") ? "Informe de 1 a 60 minutos" : "Informe de 1 a 23 horas"); return; }
    const { error } = await supabase.rpc("set_platform_setting", { _key: key, _value: value });
    if (error) { toast.error(errMsg(error)); return; }
    toast.success("Prazo atualizado");
    setDraft({ ...draft, [key]: "" });
    void qc.invalidateQueries({ queryKey: ["presence-deadlines"] });
  }
  const cur = q.data ?? DEFAULTS;
  return (
    <section className="space-y-3">
      <div>
        <h2 className="text-lg font-extrabold">Confirmação de presença e lista de reserva</h2>
        <p className="text-sm text-muted-foreground">O pedido de confirmação sai 24 horas antes do início. Quem não responde no prazo libera a vaga para a reserva.</p>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <form onSubmit={(e) => { e.preventDefault(); void save("confirmacao_horas_antes"); }} className="flex flex-wrap items-end gap-3 rounded-2xl border bg-card p-4 shadow-card">
          <Field label="Prazo para confirmar (horas antes do início)" hint={`Atual: ${cur.confirmacao_horas_antes} horas antes`}>
            <Input value={draft.confirmacao_horas_antes} onChange={(e) => setDraft({ ...draft, confirmacao_horas_antes: e.target.value })} placeholder={String(cur.confirmacao_horas_antes)} className="w-32" inputMode="numeric" />
          </Field>
          <Button variant="cta" disabled={!draft.confirmacao_horas_antes.trim()}>Salvar</Button>
        </form>
        <form onSubmit={(e) => { e.preventDefault(); void save("reserva_minutos"); }} className="flex flex-wrap items-end gap-3 rounded-2xl border bg-card p-4 shadow-card">
          <Field label="Tempo para aceitar o chamado da reserva (minutos)" hint={`Atual: ${cur.reserva_minutos} minutos`}>
            <Input value={draft.reserva_minutos} onChange={(e) => setDraft({ ...draft, reserva_minutos: e.target.value })} placeholder={String(cur.reserva_minutos)} className="w-32" inputMode="numeric" />
          </Field>
          <Button variant="cta" disabled={!draft.reserva_minutos.trim()}>Salvar</Button>
        </form>
        <form onSubmit={(e) => { e.preventDefault(); void save("entrada_horas_antes"); }} className="flex flex-wrap items-end gap-3 rounded-2xl border bg-card p-4 shadow-card">
          <Field label="Entrada liberada a partir de (horas antes do início)" hint={`Atual: ${cur.entrada_horas_antes} horas antes. Vale para celular, QR, código e portaria.`}>
            <Input value={draft.entrada_horas_antes} onChange={(e) => setDraft({ ...draft, entrada_horas_antes: e.target.value })} placeholder={String(cur.entrada_horas_antes)} className="w-32" inputMode="numeric" />
          </Field>
          <Button variant="cta" disabled={!draft.entrada_horas_antes.trim()}>Salvar</Button>
        </form>
      </div>
      <div>
        <h2 className="text-lg font-extrabold">Recados</h2>
        <p className="text-sm text-muted-foreground">Recados das empresas para os contratados. O envio pelo WhatsApp ainda não está ligado: os tempos abaixo ficam guardados para quando estiver.</p>
      </div>
      <div className="grid gap-3 md:grid-cols-3">
        {([["recado_sem_resposta_min", "Recado urgente sem resposta após (minutos)", "A empresa vê o alerta “Sem resposta há X min”."],
           ["whatsapp_recado_normal_min", "WhatsApp: recado normal não lido após (minutos)", "Ainda não envia: só guarda."],
           ["whatsapp_recado_urgente_min", "WhatsApp: recado urgente não lido após (minutos)", "Ainda não envia: só guarda."]] as const).map(([key, label, hint]) => (
          <form key={key} onSubmit={(e) => { e.preventDefault(); void save(key); }} className="flex flex-wrap items-end gap-3 rounded-2xl border bg-card p-4 shadow-card">
            <Field label={label} hint={`Atual: ${cur[key]} min. ${hint}`}>
              <Input value={draft[key]} onChange={(e) => setDraft({ ...draft, [key]: e.target.value })} placeholder={String(cur[key])} className="w-32" inputMode="numeric" />
            </Field>
            <Button variant="cta" disabled={!draft[key].trim()}>Salvar</Button>
          </form>
        ))}
      </div>
    </section>
  );
}

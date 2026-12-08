import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

/** Bump when the terms or privacy text change: everyone accepts again. */
export const TERMS_VERSION = "2026-12";

export const CONSENT_ITEMS = [
  { item: "termos", label: "Li e aceito os Termos de uso", required: true },
  { item: "privacidade", label: "Li e aceito a Política de privacidade", required: true },
  { item: "maioridade", label: "Tenho 18 anos ou mais", required: true },
  { item: "localizacao", label: "Aceito usar minha localização no check-in, só na hora de entrar e sair do trabalho", required: true },
  { item: "whatsapp_vagas", label: "Quero receber vagas novas pelo WhatsApp", required: false },
  { item: "banco_talentos", label: "Quero entrar no banco de talentos e ser encontrado por empresas", required: false },
] as const;

export type ConsentItem = (typeof CONSENT_ITEMS)[number]["item"];

type ConsentRow = { item: string; version: string; accepted: boolean; accepted_at: string };

/** The latest answer the user gave for each item. */
export function latestConsents(rows: ConsentRow[]) {
  const latest = new Map<string, ConsentRow>();
  for (const r of rows) {
    const cur = latest.get(r.item);
    if (!cur || r.accepted_at > cur.accepted_at) latest.set(r.item, r);
  }
  return latest;
}

/** Required items not yet accepted in the current version. */
export function missingRequired(rows: ConsentRow[]) {
  const latest = latestConsents(rows);
  return CONSENT_ITEMS.filter((c) => c.required).filter((c) => {
    const r = latest.get(c.item);
    return !r || !r.accepted || r.version !== TERMS_VERSION;
  }).map((c) => c.item);
}

export const myConsentsQuery = queryOptions({
  queryKey: ["my-consents"],
  queryFn: async () => {
    const { data, error } = await supabase.from("consents").select("item, version, accepted, accepted_at").order("accepted_at", { ascending: false });
    if (error) throw error;
    return data;
  },
});

// Kit de entrega (0156): per job role, only when the company turns it on. Items are a mark ("item", optional number)
// or a typed amount ("valor", e.g. change money). Gate hands over → worker confirms "Recebi" → gate records the return.
export type KitKind = "item" | "valor";
export type KitLine = {
  booking_id: string;
  item_id: string;
  label: string;
  kind: KitKind | string;
  delivered_at: string | null;
  amount: number | null;
  note: string | null;
  received_at: string | null;
  returned_at: string | null;
  returned_amount: number | null;
  return_note: string | null;
};
export type KitState =
  | "sem_kit"
  | "a_entregar"
  | "aguardando_confirmacao"
  | "com_a_pessoa"
  | "devolvido"
  | "devolvido_com_falta";

export const KIT_STATE_LABEL: Record<KitState, string> = {
  sem_kit: "",
  a_entregar: "Kit a entregar",
  aguardando_confirmacao: "Kit entregue · falta a pessoa confirmar",
  com_a_pessoa: "Kit com a pessoa",
  devolvido: "Kit devolvido",
  devolvido_com_falta: "Kit devolvido com falta",
};

/** Where one person's kit stands, from the board lines of that booking. */
export function kitState(lines: KitLine[]): KitState {
  if (!lines.length) return "sem_kit";
  const delivered = lines.filter((l) => l.delivered_at);
  if (!delivered.length) return "a_entregar";
  if (delivered.every((l) => l.returned_at))
    return kitShortfall(delivered).length ? "devolvido_com_falta" : "devolvido";
  return delivered.some((l) => !l.received_at) ? "aguardando_confirmacao" : "com_a_pessoa";
}

/** Typed amounts that came back short: "Troco: faltou R$ 50,00". */
export function kitShortfall(lines: KitLine[]): { label: string; missing: number }[] {
  return lines
    .filter(
      (l) =>
        l.kind === "valor" &&
        l.returned_at &&
        Number(l.returned_amount ?? 0) < Number(l.amount ?? 0),
    )
    .map((l) => ({
      label: l.label,
      missing: Number(l.amount ?? 0) - Number(l.returned_amount ?? 0),
    }));
}

/** Parses a typed money value ("200", "200,50", "R$ 1.200,00"); null when empty or invalid. */
export function parseMoney(text: string): number | null {
  const t = text.replace(/[^\d,.-]/g, "").trim();
  if (!t) return null;
  const n = Number(t.includes(",") ? t.replace(/\./g, "").replace(",", ".") : t);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
}

export function groupByBooking(lines: KitLine[]) {
  const m = new Map<string, KitLine[]>();
  for (const l of lines) m.set(l.booking_id, [...(m.get(l.booking_id) ?? []), l]);
  return m;
}

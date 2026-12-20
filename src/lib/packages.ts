// Pacotes de pessoas (0183): pure helpers for the balance bar and the package list (tested).

export type PersonPackage = { id: string; name: string; people: number; price: number; founders_only?: boolean };
export type CreditLot = {
  id: string; people: number; remaining: number; absorbed: number; source: "pacote" | "sobra" | "cortesia";
  status: "aguardando" | "ativo" | "vencido" | "cancelado"; activated_at: string | null; expires_at: string | null; payment_id: string | null;
};
export type PackagesStatus = {
  on: boolean; switch_on: boolean; balance: number; total: number; extra_price: number; open_people: number;
  pending_extras: number; lots: CreditLot[]; packages: PersonPackage[];
  /** Last day of the founder price (0244), when the company is a founder. */
  founder_until?: string | null;
};

export const unitPrice = (p: { people: number; price: number }) => Math.round((Number(p.price) / p.people) * 100) / 100;

/** "Usou X de Y": active balance only; extras (beyond the balance, charged after the event) are shown apart. */
export function balanceBar(s: Pick<PackagesStatus, "balance" | "total" | "pending_extras">) {
  const total = Number(s.total);
  const used = Math.max(0, total - Number(s.balance));
  return { used, total, left: Number(s.balance), pct: total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0, extras: Number(s.pending_extras) };
}

/** The package that pays off for a given number of people, or null (pay per person). */
export function cheapestFor(people: number, packages: PersonPackage[], perPerson: number): PersonPackage | null {
  const fits = packages.filter((p) => p.people >= people).sort((a, b) => Number(a.price) - Number(b.price))[0];
  return fits && Number(fits.price) < people * perPerson ? fits : null;
}

/** Soonest date a part of the balance ends, with how many people. */
export function nextExpiry(lots: CreditLot[]): { date: string; people: number } | null {
  const act = lots.filter((l) => l.status === "ativo" && l.remaining > 0 && l.expires_at).sort((a, b) => a.expires_at!.localeCompare(b.expires_at!));
  return act[0] ? { date: act[0].expires_at!, people: act[0].remaining } : null;
}

/** What the purchase does: settles the open people first, the rest becomes balance. */
export function purchaseNote(pk: PersonPackage, openPeople: number): string {
  if (!openPeople) return `${pk.people.toLocaleString("pt-BR")} pessoas entram no seu saldo quando o Pix for pago.`;
  return `Quita as ${openPeople} pessoas em aberto e ${(pk.people - openPeople).toLocaleString("pt-BR")} entram no seu saldo quando o Pix for pago.`;
}

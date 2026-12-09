/** Seller area helpers: the client's one-time link and how it is shared. */
const OWNER_KEY = "gj_owner_invite";
export function saveOwnerInvite(token: string) { try { localStorage.setItem(OWNER_KEY, token); } catch { /* private mode */ } }
export function pendingOwnerInvite(): string | null { try { return localStorage.getItem(OWNER_KEY); } catch { return null; } }
export function clearOwnerInvite() { try { localStorage.removeItem(OWNER_KEY); } catch { /* ignore */ } }

export const ownerInviteUrl = (origin: string, token: string) => `${origin}/ativar-empresa/${token}`;

/** WhatsApp link with the activation text; with a Brazilian phone it opens that chat, otherwise the contact picker. */
export function ownerInviteWhatsapp(url: string, company: string, ownerName: string | null, contact: string | null) {
  const first = ownerName?.trim().split(/\s+/)[0];
  const text = `Oi${first ? `, ${first}` : ""}! Deixei a ${company} pronta na GiraJob. Para ativar e começar a publicar vagas, toque no link e entre com o seu e-mail ou Google: ${url}`;
  const digits = (contact ?? "").replace(/\D/g, "");
  const phone = digits.length >= 10 && digits.length <= 11 ? `55${digits}` : digits.length >= 12 && digits.startsWith("55") ? digits : "";
  return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
}

export type SellerCompany = {
  company_id: string; name: string; document: string | null; city: string | null; state: string | null;
  owner_name: string | null; invited_name: string | null; invited_contact: string | null; claimed: boolean;
  invite_valid: boolean; blocked: boolean; created_at: string; jobs_30d: number; jobs_total: number;
  last_event: string | null; hires_30d: number;
};

/** Where each client stands, for the seller's follow-up. */
export function sellerStatus(c: SellerCompany, now = new Date()): { label: string; tone: "ok" | "wait" | "bad" | "off" } {
  if (c.blocked) return { label: "Bloqueada", tone: "bad" };
  if (!c.claimed) return c.invite_valid ? { label: "Aguardando o cliente ativar", tone: "wait" } : { label: "Link vencido: gere outro", tone: "bad" };
  if (!Number(c.jobs_total)) return { label: "Ativa, ainda sem eventos", tone: "wait" };
  const idleDays = c.last_event ? Math.floor((now.getTime() - new Date(c.last_event).getTime()) / 86400_000) : 999;
  if (idleDays > 30) return { label: `Parada há ${idleDays} dias`, tone: "bad" };
  return { label: "Usando", tone: "ok" };
}

const SELLER_KEY = "gj_seller_invite";
export function saveSellerInvite(token: string) { try { localStorage.setItem(SELLER_KEY, token); } catch { /* private mode */ } }
export function pendingSellerInvite(): string | null { try { return localStorage.getItem(SELLER_KEY); } catch { return null; } }
export function clearSellerInvite() { try { localStorage.removeItem(SELLER_KEY); } catch { /* ignore */ } }
export const sellerInviteUrl = (origin: string, token: string) => `${origin}/convite-vendedor/${token}`;

/** "25% da taxa por 12 meses" — how the seller's terms read. */
export function termsText(pct: number, months: number | null, base: string) {
  return `${Number(pct).toLocaleString("pt-BR")}% ${base} ${months ? `por ${months} ${months === 1 ? "mês" : "meses"} a partir do cadastro` : "sem prazo"}`;
}

export type SellerWithdrawal = {
  id: string; at: string; amount: number; status: WithdrawalStatus; reason: string | null;
  invoice: boolean; invoice_number: string | null; decided_at: string | null;
};
export type WithdrawalStatus = "pedido" | "pago" | "recusado" | "cancelado";

export type SellerStatement = {
  terms: { pro_fee_pct: number; company_pct: number; months: number | null; active: boolean; pix_key: string | null };
  profile_done: boolean; invoice_required: boolean;
  workers: number; workers_worked: number; companies: number; earned_month: number; unpaid: number; available: number; paid: number;
  recent: { at: string; kind: string; who: string; base: number; pct: number; amount: number; paid: boolean; requested?: boolean }[];
  payouts: { at: string; amount: number; note: string | null }[];
  withdrawals: SellerWithdrawal[];
};

export type SellerProfile = { full_name: string | null; document: string | null; phone: string | null; pix_key: string | null; done: boolean };

/** How a withdrawal request reads for the seller and the admin. */
export const WITHDRAWAL_LABEL: Record<WithdrawalStatus, { label: string; tone: "published" | "paused" | "blocked" | "draft" }> = {
  pedido: { label: "Aguardando pagamento", tone: "paused" },
  pago: { label: "Pago", tone: "published" },
  recusado: { label: "Não aprovado", tone: "blocked" },
  cancelado: { label: "Cancelado", tone: "draft" },
};

/** First problem in the seller's data form, or null (mirrors set_my_seller_profile). */
export function sellerProfileProblem(p: { full_name: string; document: string; phone: string; pix_key: string }, validCpf: (d: string) => boolean): string | null {
  const name = p.full_name.trim();
  if (name.length < 5 || !/\s/.test(name)) return "Informe o seu nome completo";
  const d = p.document.replace(/\D/g, "");
  if (d.length !== 11 && d.length !== 14) return "Informe o seu CPF ou o CNPJ";
  if (d.length === 11 && !validCpf(d)) return "CPF inválido";
  const ph = p.phone.replace(/\D/g, "");
  if (ph.length !== 10 && ph.length !== 11) return "Informe o seu telefone com DDD";
  if (p.pix_key.trim().length < 3) return "Informe a sua chave Pix";
  return null;
}

/** Where an invoice goes in the private 'documents' bucket (the database only accepts this folder). */
export function invoicePath(userId: string, name: string, now = Date.now()): string {
  const ext = (name.split(".").pop() ?? "bin").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "bin";
  return `${userId}/notas/${now}.${ext}`;
}

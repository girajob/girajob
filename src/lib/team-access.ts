// Company team access and the gate (portaria): pure helpers (tested).

export type Perm = "portaria" | "listas" | "vagas" | "financeiro" | "ocorrencias" | "caixa" | "mensagens";

export const PERMS: { id: Perm; label: string; what: string; soon?: boolean }[] = [
  { id: "portaria", label: "Check-in e portaria", what: "Ler QR ou código, conferir a foto, entrada e saída, imprimir a lista" },
  { id: "listas", label: "Ver equipe e listas", what: "Contratados de cada evento, funções e telefones" },
  { id: "vagas", label: "Criar e editar vagas", what: "Publicar, contratar e chamar reserva" },
  { id: "financeiro", label: "Financeiro", what: "Diárias, pagamentos, bônus e vendas do evento" },
  { id: "ocorrencias", label: "Ocorrências", what: "Registrar e responder ocorrências e elogios" },
  { id: "mensagens", label: "Enviar mensagens", what: "Mandar recados, inclusive urgentes, para quem está contratado nos eventos (o telefone continua protegido)" },
  { id: "caixa", label: "Fechar caixa", what: "Na saída, digitar quanto cada caixa vendeu por forma de pagamento (use junto com Check-in e portaria)" },
];

export const PRESETS: { id: string; label: string; hint: string; perms: Perm[] }[] = [
  { id: "portaria", label: "Portaria", hint: "Check-in", perms: ["portaria"] },
  { id: "portaria_caixa", label: "Portaria e caixa", hint: "Check-in e fechamento de caixa", perms: ["portaria", "caixa"] },
  { id: "gerente", label: "Gerente", hint: "Tudo, menos financeiro", perms: ["portaria", "listas", "vagas", "ocorrencias"] },
  { id: "financeiro", label: "Financeiro", hint: "Pagamentos e listas", perms: ["listas", "financeiro"] },
];

/** The preset these permissions match, or null for "Personalizado". */
export function presetOf(perms: string[]): string | null {
  const key = [...perms].sort().join(",");
  return PRESETS.find((p) => [...p.perms].sort().join(",") === key)?.id ?? null;
}

export function profileLabel(perms: string[]): string {
  const id = presetOf(perms);
  return PRESETS.find((p) => p.id === id)?.label ?? "Personalizado";
}

/** Link the owner sends; the person opens it on their own phone. */
export function inviteLink(origin: string, token: string): string {
  return `${origin}/convite/${token}`;
}

export function whatsappInvite(link: string, company: string, name: string, contact: string | null): string {
  const text = `Oi, ${name.split(" ")[0]}! Você foi adicionado(a) à equipe da ${company} no GiraJob. Crie sua senha por este link (vale 7 dias): ${link}`;
  const digits = (contact ?? "").replace(/\D/g, "");
  const phone = digits.length >= 10 && digits.length <= 11 ? `55${digits}` : digits.length >= 12 && digits.length <= 13 ? digits : "";
  return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
}

/** What the worker's QR holds is the token; a typed entry code is 6 digits. */
export function readGateInput(raw: string): { qr?: string; code?: string } {
  const v = raw.trim();
  if (/^\d{6}$/.test(v.replace(/\s/g, ""))) return { code: v.replace(/\s/g, "") };
  return v ? { qr: v } : {};
}

export const GATE_STATUS: Record<string, { label: string; tone: "ok" | "muted" | "info" | "bad" }> = {
  dentro: { label: "Entrou", tone: "ok" },
  chegou: { label: "Na porta", tone: "info" },
  saiu: { label: "Saiu", tone: "muted" },
  falta: { label: "Falta", tone: "info" },
  atrasado: { label: "Atrasado", tone: "bad" },
};

const PENDING_KEY = "gj_invite_token";
export function savePendingInvite(token: string) { try { localStorage.setItem(PENDING_KEY, token); } catch { /* private mode */ } }
export function pendingInvite(): string | null { try { return localStorage.getItem(PENDING_KEY); } catch { return null; } }
export function clearPendingInvite() { try { localStorage.removeItem(PENDING_KEY); } catch { /* ignore */ } }

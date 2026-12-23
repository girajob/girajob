export const NOTICE_KINDS = [
  "contratado", "confirmar_presenca", "chamado_reserva", "convite", "evento_alterado",
  "vagas_novas", "pagamento", "empresa_desistencia", "empresa_atraso", "ocorrencia",
  "nova_candidatura", "admin_empresa", "admin_vaga", "admin_cadastro", "campanha", "recado", "recado_resposta",
] as const;
export type NoticeKind = (typeof NOTICE_KINDS)[number];

export const KIND_LABEL: Record<NoticeKind, string> = {
  contratado: "Fui contratado",
  confirmar_presenca: "Confirmar presença",
  chamado_reserva: "Chamado da lista de reserva",
  convite: "Convite para uma vaga",
  evento_alterado: "Evento alterado",
  vagas_novas: "Vagas novas",
  pagamento: "Pagamento da diária",
  empresa_desistencia: "Profissional desistiu",
  empresa_atraso: "Profissional atrasado",
  ocorrencia: "Ocorrência no evento",
  nova_candidatura: "Nova candidatura",
  admin_empresa: "Empresa nova para aprovar",
  admin_vaga: "Vaga nova (para aprovar ou publicada)",
  admin_cadastro: "Cadastro de profissional para aprovar",
  campanha: "Campanhas da GiraJob (vagas na sua cidade para divulgar)",
  recado: "Recado da empresa",
  recado_resposta: "Resposta a um recado",
};

export const PRO_KINDS: NoticeKind[] = ["contratado", "confirmar_presenca", "chamado_reserva", "convite", "evento_alterado", "vagas_novas", "pagamento", "campanha"];
export const COMPANY_KINDS: NoticeKind[] = ["nova_candidatura", "empresa_desistencia", "empresa_atraso", "ocorrencia", "recado_resposta"];
export const ADMIN_KINDS: NoticeKind[] = ["admin_empresa", "admin_vaga", "admin_cadastro"];

/** Approved WhatsApp template per kind. "vagas_novas" and "pagamento" are never here: push only. */
const WHATSAPP_TEMPLATES: Partial<Record<NoticeKind, string>> = {
  contratado: "girajob_contratado",
  confirmar_presenca: "girajob_confirmar_presenca",
  chamado_reserva: "girajob_chamado_reserva",
  convite: "girajob_convite",
  evento_alterado: "girajob_evento_alterado",
  empresa_desistencia: "girajob_empresa_desistencia",
};

export const isWhatsappKind = (kind: string): boolean => kind in WHATSAPP_TEMPLATES;

/** Template to use on WhatsApp, or null when this notice must not go there. */
export function whatsappTemplateFor(kind: string | null, urgent: boolean): string | null {
  if (!kind) return null;
  const template = WHATSAPP_TEMPLATES[kind as NoticeKind];
  if (!template) return null;
  // Withdrawals only reach WhatsApp when the event is less than 24 h away (urgent).
  if (kind === "empresa_desistencia" && !urgent) return null;
  return template;
}

export const WHATSAPP_COST_BRL = 0.035;
export const whatsappCost = (messages: number) => Math.round(messages * WHATSAPP_COST_BRL * 1000) / 1000;

/** Digits-only international number for WhatsApp; Brazilian numbers get 55. */
export function whatsappNumber(phone: string | null | undefined): string | null {
  if (!phone) return null;
  const international = phone.trim().startsWith("+");
  const digits = phone.replace(/\D/g, "").replace(/^0+/, "");
  if (international) return digits.length >= 8 && digits.length <= 15 ? digits : null;
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  if ((digits.length === 12 || digits.length === 13) && digits.startsWith("55")) return digits;
  return null;
}

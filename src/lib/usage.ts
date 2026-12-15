// Admin "Uso das funções": labels and reading helpers (tested).

export type UsageRow = { feature: string; companies: number; uses: number; last_at: string | null };
export type EventProcess = {
  events: number; companies: number; hired: number; confirmed: number; entered: number; no_show: number; late: number;
  arrived_by_phone: number; left_early: number; to_pay: number; paid: number; pay_hours_median: number | null;
  rating: number | null; company_rating: number | null;
};

export const FEATURE_GROUPS = ["Antes do evento", "No dia do evento", "Depois do evento", "Equipe e empresa"] as const;
type Group = (typeof FEATURE_GROUPS)[number];

export const FEATURES: Record<string, { label: string; group: Group; what: string }> = {
  vagas_publicadas: { label: "Vagas publicadas", group: "Antes do evento", what: "Base para comparar: empresas que publicaram no período" },
  varios_dias: { label: "Evento de vários dias", group: "Antes do evento", what: "Vagas criadas com mais de um dia" },
  serie: { label: "Vaga que se repete", group: "Antes do evento", what: "Séries semanais criadas" },
  convite_equipe: { label: "Convidar profissionais", group: "Antes do evento", what: "Convites enviados para uma vaga" },
  reserva: { label: "Lista de reserva", group: "Antes do evento", what: "Pessoas colocadas na reserva" },
  treinamento: { label: "Treinamento", group: "Antes do evento", what: "Materiais de treinamento enviados" },
  mudanca_horario: { label: "Mudança de horário", group: "Antes do evento", what: "Vezes que o horário de um evento mudou" },
  cheguei: { label: "\"Cheguei\" pelo celular", group: "No dia do evento", what: "Chegadas marcadas pelo celular no local" },
  entrada_qr: { label: "Entrada por QR", group: "No dia do evento", what: "Entradas validadas lendo o QR" },
  entrada_codigo: { label: "Entrada por código", group: "No dia do evento", what: "Entradas com o código de 6 números" },
  entrada_portaria: { label: "Entrada manual (documento)", group: "No dia do evento", what: "Entradas manuais com RG ou CNH" },
  entrada_celular: { label: "Entrada direto pelo celular", group: "No dia do evento", what: "Eventos sem portaria: o Cheguei vale como entrada" },
  entrada_rosto: { label: "Entrada pelo rosto", group: "No dia do evento", what: "Entradas por reconhecimento facial" },
  kit: { label: "Kit de entrega", group: "No dia do evento", what: "Itens entregues na portaria" },
  caixa: { label: "Fechamento de caixa", group: "No dia do evento", what: "Vendas lançadas por forma de pagamento" },
  substituto: { label: "Chamar substituto", group: "No dia do evento", what: "Chamados de substituto feitos" },
  mensagem_equipe: { label: "Mensagem para a equipe", group: "No dia do evento", what: "Mensagens enviadas aos contratados" },
  saida_antes: { label: "Saída antes do fim", group: "No dia do evento", what: "Pessoas liberadas ou dispensadas antes do fim" },
  vendas_arquivo: { label: "Importar vendas (arquivo)", group: "Depois do evento", what: "Arquivos de vendas confirmados" },
  comissao: { label: "Comissão", group: "Depois do evento", what: "Comissões calculadas" },
  pagamento_marcado: { label: "Marcar pagamento", group: "Depois do evento", what: "Pagamentos marcados como pagos pela empresa" },
  avaliacao: { label: "Avaliar a equipe", group: "Depois do evento", what: "Avaliações feitas pela empresa" },
  ocorrencia: { label: "Ocorrências e elogios", group: "Depois do evento", what: "Registros abertos" },
  pix_mercado_pago: { label: "Pix automático (Mercado Pago)", group: "Equipe e empresa", what: "Cobranças da GiraJob pagas pelo Pix automático" },
  equipe_acessos: { label: "Acessos da equipe", group: "Equipe e empresa", what: "Pessoas da empresa que aceitaram o convite" },
  favoritos: { label: "Minha equipe (favoritos)", group: "Equipe e empresa", what: "Profissionais salvos como favoritos" },
};

/** "Sem uso" = nobody used it in the period; "Pouco uso" = under a quarter of the companies that published. */
export function usageLevel(row: UsageRow, base: number): "sem_uso" | "pouco" | "bom" {
  if (row.uses === 0) return "sem_uso";
  if (base > 0 && row.companies / base < 0.25) return "pouco";
  return "bom";
}

export function pct(part: number, total: number): string {
  if (!total) return "—";
  return `${Math.round((part / total) * 100)}%`;
}

/** Rows of one group, most used first; unknown keys are ignored. */
export function groupRows(rows: UsageRow[], group: Group): UsageRow[] {
  return rows
    .filter((r) => FEATURES[r.feature]?.group === group)
    .sort((a, b) => b.companies - a.companies || b.uses - a.uses || FEATURES[a.feature]!.label.localeCompare(FEATURES[b.feature]!.label));
}

export function hoursText(h: number | null): string {
  if (h == null) return "—";
  if (h < 24) return `${Math.round(h)} h`;
  const d = h / 24;
  return `${d.toFixed(d < 10 ? 1 : 0).replace(".", ",")} dias`;
}

// "Como funciona": the step-by-step guides for the worker and for the company. Plain data, so screens and tests share it.

export type GuideIcon =
  | "user" | "search" | "send" | "badge" | "bell" | "qr" | "logout" | "wallet" | "star"
  | "building" | "megaphone" | "users" | "door" | "receipt" | "chart" | "shield" | "map" | "siren" | "learn";

export type GuideStep = { icon: GuideIcon; title: string; text: string; tips?: string[] };
export type Guide = { audience: "pro" | "company"; title: string; intro: string; steps: GuideStep[]; good: string[]; news: string[] };

/** Raise when the guides gain something people already using the app should see: the home card shows again with "news". */
export const GUIDE_VERSION = 6;

export function workerGuide(entryHours: number): Guide {
  return {
    audience: "pro",
    title: "Como funciona para quem trabalha",
    intro: "Do cadastro até o dinheiro na conta: veja cada passo de um trabalho pela GiraJob.",
    steps: [
      { icon: "user", title: "Complete o seu cadastro", text: "Em 4 passos: seus dados, as funções que você faz, uma selfie com o RG ou a CNH, e a sua chave Pix. A GiraJob confere e libera a conta (só para maiores de 18 anos).", tips: ["A selfie vira a foto do perfil e é ela que a empresa vê: rosto de frente e bem iluminado", "A câmera tira a foto sozinha; se demorar, toque em Tirar foto", "Marque todas as funções que você sabe fazer"] },
      { icon: "search", title: "Encontre vagas", text: "Em Explorar aparecem as vagas dentro do seu raio (você escolhe em Disponibilidade; sem escolher, 50 km), em lista ou no mapa. Quando sai uma vaga nova da sua função, você recebe um aviso no celular.", tips: ["Viajando? Toque em Usar onde estou agora e veja as vagas da cidade em que você está", "Mudou de cidade de vez? Atualize o endereço no Perfil"] },
      { icon: "map", title: "Vagas em outras cidades", text: "Para ver vagas longe do seu raio, arraste o mapa ou toque em Mostrar todas. Para se candidatar a uma delas, confirme que estará na cidade no dia do evento, por sua conta.", tips: ["A empresa vê a distância e o seu compromisso, e decide se contrata", "Se você já estiver na cidade ao se candidatar, a empresa vê Está na cidade do evento agora"] },
      { icon: "send", title: "Candidate-se", text: "Escolha o cargo e toque em Quero esta vaga. Você pode ter mais de uma vaga no mesmo dia, desde que haja pelo menos 1 hora entre o fim de uma e o começo da outra.", tips: ["Evento de vários dias: você é contratado uma vez, registra entrada e saída em cada dia e recebe a diária de cada dia trabalhado", "Cada dia mostra o horário e as horas de trabalho"] },
      { icon: "badge", title: "A empresa contrata você", text: "Quando a empresa aceita, chega o aviso Você foi contratado e o trabalho aparece na sua Agenda, com local, horário e diária." },
      { icon: "learn", title: "Leia o treinamento", text: "Se a empresa mandou um material (como usar o sistema do caixa, postos da segurança…), aparece Treinamento pendente na Agenda. Abra, leia ou assista e toque em Li e estou ciente. Ficou com dúvida? Toque em Tenho uma dúvida." },
      { icon: "bell", title: "Confirme a sua presença", text: "24 horas antes do início chega o pedido Confirme sua presença. Responda até 2 horas antes do início; 4 horas antes chega um último aviso. Quem não responde perde a vaga para a lista de reserva e é avisado.", tips: ["Não vai poder ir? Toque em Não vou poder ir na Agenda o quanto antes: outra pessoa é chamada. Com menos de 24 h fica no histórico", "A empresa pode mandar recados, como chegar mais cedo", "Se a empresa dispensar você antes da entrada, você é avisado e isso não conta como falta", "Se a empresa cancelar o evento, você recebe o aviso com o motivo e isso também não conta contra você"] },
      { icon: "siren", title: "Chamados urgentes e reserva", text: "Com o evento já começado, a empresa pode precisar de gente na hora. Chega um aviso Chamado urgente (ou um link no WhatsApp): quem aceitar primeiro fica com a vaga e já entra confirmado, com o horário de chegada do chamado.", tips: ["Na lista de reserva, você está de prontidão: a empresa pode contratar você direto, com o aviso Precisamos de você agora", "Não pode ir? Toque em Não posso ir no aviso: a vaga volta e isso não conta contra você", "Para aceitar um chamado, o cadastro precisa estar aprovado"] },
      { icon: "qr", title: "Chegou: Cheguei e portaria", text: `O "Cheguei" abre ${entryHours} ${entryHours === 1 ? "hora" : "horas"} antes do seu horário. No local, toque em Cheguei no celular: isso marca o horário da sua chegada. Depois vá até a portaria e valide a entrada com o rosto, o QR ou o seu código de 6 números.`, tips: ["O atraso conta pela chegada, não pela fila da portaria", "Celular sem bateria? A portaria registra conferindo o seu documento", "Quem não chega fica com falta"] },
      { icon: "logout", title: "Na saída, registre a saída", text: "Em evento com portaria, a saída é registrada na portaria, como a entrada. Em evento sem portaria, registre a saída pelo celular. Se ninguém registrar, o sistema fecha no horário de término do evento.", tips: ["Precisou ir embora antes do fim? Toque em Preciso sair antes e conte o motivo: a empresa é avisada e a saída é feita na portaria. Sem completar o dia, a empresa decide sobre a diária", "Sem portaria, o botão Registrar saída abre nos últimos 30 minutos do evento", "Se a empresa mandar você embora, ela informa se paga ou não, e você recebe um aviso com o motivo. Discorda? Fale com a GiraJob pela Ajuda"] },
      { icon: "wallet", title: "Receba o pagamento", text: "A diária é paga por Pix (ou em dinheiro) pela empresa, ou pela GiraJob, conforme a vaga. Acompanhe em Ganhos. Não caiu? Toque em Não recebi e a empresa é avisada.", tips: ["Quando a empresa paga direto, a taxa de uso da GiraJob fica com você: você tem alguns dias para pagar pelo Pix do app. Depois do prazo, as candidaturas ficam bloqueadas, e para entrar no próximo trabalho a taxa precisa estar paga"] },
      { icon: "star", title: "Avalie e seja avaliado", text: "Depois da saída, você tem 7 dias para dar estrelas à empresa. Ela também avalia você: boas avaliações e nenhuma falta colocam você na frente nas próximas escolhas. As notas recebidas não aparecem para você." },
    ],
    good: ["Chegue no horário e registre a entrada", "Confirme a presença sempre", "Ative os avisos no celular para não perder chamados urgentes", "Mantenha o Pix atualizado no Perfil", "Dúvidas: Fale com a GiraJob"],
    news: [
      "Eventos de vários dias: veja cada dia com o horário e as horas, e a diária por dia com o total",
      "Explorar por cidade: toque na cidade ou digite (aceita sem acento e com pequeno erro)",
      "Kit e caixa: confirme o que recebeu e aceite (ou conteste) o fechamento do seu caixa na Agenda",
      "Evento cancelado pela empresa: você recebe o aviso com o motivo e não conta contra você",
      "Treinamento: leia o material da empresa antes do evento e marque Li e estou ciente",
      "Não vou poder ir: avise pela Agenda e outra pessoa é chamada",
      "Precisa sair antes do fim? Toque em Preciso sair antes; a saída é feita na portaria",
      "Vagas por perto, Usar onde estou agora e vagas em outras cidades pelo mapa",
      "Chamados urgentes e reserva de prontidão: quem aceitar primeiro fica",
    ],
  };
}

export function companyGuide(entryHours: number): Guide {
  return {
    audience: "company",
    title: "Como funciona para a sua empresa",
    intro: "Da vaga publicada à equipe paga: veja cada passo de um evento pela GiraJob.",
    steps: [
      { icon: "building", title: "Cadastre a empresa e escolha o plano", text: "CNPJ (ou CPF), endereço e logo. Logo depois do cadastro você já escolhe o plano; nada é cobrado enquanto a GiraJob analisa o cadastro. Acompanhe e troque em Meu plano." },
      { icon: "megaphone", title: "Publique a vaga", text: "Coloque o evento, os cargos (garçom, bartender, segurança…), quantas pessoas, a diária e o horário de entrada de cada cargo, o ponto de check-in no mapa e as formas de entrada aceitas.", tips: ["A GiraJob confere cada vaga nova em até 12 horas", "Depois de aprovada, quem faz aquela função por perto recebe um aviso", "Evento de vários dias: marque Evento de vários dias e ajuste o horário de cada dia; na vaga, dá para ajustar o horário de cada cargo em cada dia"] },
      { icon: "users", title: "Escolha a equipe", text: "Veja cada candidato com selfie, selo de avaliação (Bem avaliado, Avaliações mistas ou Poucas avaliações), trabalhos concluídos, alerta de falta e a distância até o evento. Contrate um por um, use Contratar todos (pela ordem de candidatura, até acabarem as vagas) ou ponha na reserva. Convide quem já é da Sua equipe ou dos favoritos.", tips: ["Candidato de outra cidade aparece com a distância e o compromisso de estar lá no dia; quem já está na cidade aparece em verde", "Deixe de 15% a 20% a mais na reserva (3 ou 4 para 20 vagas), de preferência gente que você já conhece", "Antes do início, se alguém sai, a reserva é chamada sozinha; para mais gente, amplie o cargo"] },
      { icon: "learn", title: "Treine a equipe", text: "Em Treinamentos, suba um PDF, vídeo ou link para uma função (ex.: Sistema de caixa para Caixa), ou anexe um arquivo na vaga. Quem está contratado recebe o aviso e você vê quem leu, quem marcou ciente e quem tem dúvida." },
      { icon: "bell", title: "Acompanhe até o dia", text: "Na página da vaga, Equipe contratada mostra a foto de cada pessoa (toque para ver o histórico) e as etapas mostram quem confirmou presença. Lembre quem não confirmou, dispense quem não vai mais e mande mensagens para a equipe (ex.: o evento vai começar mais cedo).", tips: ["Dá para dispensar até a pessoa entrar, mesmo com o evento começado; depois da entrada, registre a saída na portaria", "Quem é dispensado é avisado e isso não conta contra a pessoa", "Evento cancelado ou adiado? Antes do início, toque em Cancelar evento e escreva o motivo: toda a equipe, os candidatos e a reserva são avisados, não conta contra ninguém e o evento não é cobrado do seu plano. Remarcou? Use Duplicar"] },
      { icon: "door", title: "Portaria: entrada e saída", text: `Abra a Portaria no celular. A entrada é liberada ${entryHours} ${entryHours === 1 ? "hora" : "horas"} antes do horário de cada pessoa, pelo rosto, QR, código de 6 números ou, em último caso, manualmente conferindo RG ou CNH. O "Cheguei" do celular marca a chegada de cada pessoa e mostra quem está na porta esperando.`, tips: ["Dê acesso só à portaria para quem fica na entrada (Acessos da equipe)", "Atrasos de mais de 15 minutos aparecem em destaque e você é avisado", "Quem esquecer de registrar a saída sai automaticamente no fim do evento", "A saída normal é um toque em Saída. Só em casos isolados use Antes do fim: Liberar sem pagamento, Dispensar sem pagamento (com motivo) ou Dispensar e pagar. Sem pagamento, também não há taxa da GiraJob"] },
      { icon: "siren", title: "Faltou gente com o evento começado", text: "Toque em Chamar substituto na página da vaga (a partir de 3 horas antes do início). Escolha a função, quantas pessoas e até que horas devem chegar, e chame: quem se candidatou, sua reserva, seus favoritos e quem já trabalhou com você. Os primeiros que aceitarem entram contratados e confirmados.", tips: ["Gere o link e mande no WhatsApp: qualquer profissional aprovado que abrir pode aceitar", "Anunciar perto do evento avisa os profissionais da função a até 20 km", "Marcou só gente da reserva? Contratar direto, sem esperar resposta; quem não puder toca em Não posso ir e você é avisado", "Substitutos são vagas a mais: ninguém da equipe é dispensado sozinho"] },
      { icon: "receipt", title: "Kit, caixa e vendas", text: "Na vaga, ligue o Kit (máquina, troco, rádio…) e as Vendas do evento: a portaria entrega o kit, digita o fechamento de cada caixa por forma de pagamento (Débito, Crédito, Dinheiro, Pix) e a pessoa aceita ou contesta no celular. As vendas aceitas geram a comissão de quem vende.", tips: ["Dê a permissão Fechar caixa para quem fecha os caixas", "Também dá para importar o arquivo de vendas do seu sistema"] },
      { icon: "receipt", title: "Pague a equipe", text: "Em Pagamentos sai a lista de quem trabalhou, com a chave Pix de cada pessoa. Pague cada pessoa e marque como pago.", tips: ["Se alguém disser Não recebi, você responde ali mesmo com o comprovante", "O evento encerra sozinho 3 horas depois do fim (ou antes, em Encerrar). Pagamentos e avaliações continuam abertos", "Quem faltou ou saiu sem pagamento fica no histórico, fora do total a pagar"] },
      { icon: "chart", title: "Controle no Financeiro", text: "Veja por mês os eventos, o custo de cada equipe, o que já foi pago e a sua mensalidade com a GiraJob. Relatórios mostram o resultado de cada evento." },
      { icon: "star", title: "Avalie a equipe", text: "Dê estrelas a quem trabalhou, registre ocorrências ou elogios, adicione os melhores à Sua equipe ou marque Não trabalhar mais." },
    ],
    good: ["Publique com antecedência", "Deixe gente na reserva", "Acompanhe as confirmações até 2 h antes do início", "Abra a Portaria antes do horário", "Pague no prazo combinado"],
    news: [
      "Plano escolhido já no cadastro e Meu plano no menu",
      "Vários dias com horário diferente em cada dia e por cargo",
      "Fechamento de caixa e vendas por forma de pagamento, com aceite de quem vendeu",
      "Kit de entrega com confirmação de quem recebeu",
      "Painel com Confirmaram presença e Preenchimento dos próximos eventos",
      "Cancelar evento (antes do início): com motivo, toda a equipe avisada e o evento não é cobrado",
      "O evento encerra sozinho 3 horas depois do fim",
      "Treinamentos: mande PDF, vídeo ou link para a equipe e veja quem leu e quem tem dúvida",
      "Saída antes do fim, em casos isolados: liberar ou dispensar sem pagamento, ou dispensar e pagar",
      "Aviso na hora quando alguém pede para sair antes",
      "Selo de avaliação nos candidatos e Contratar todos",
      "Chamar substituto: link no WhatsApp, anúncio a até 20 km e reserva contratada direto",
      "Mensagem para Quem trabalhou depois do evento",
    ],
  };
}

const KEY = (audience: string) => `girajob.como-funciona.visto.${audience}`;
/** What the home card should show on this device: the welcome (never seen), the news (seen an older version) or nothing. */
export function cardMode(stored: string | null, version = GUIDE_VERSION): "novo" | "novidades" | null {
  if (stored === null) return "novo";
  const seen = stored === "1" ? 1 : Number(stored) || 0;
  return seen >= version ? null : "novidades";
}
export function guideCardMode(audience: string) {
  try { return cardMode(localStorage.getItem(KEY(audience))); } catch { return null; }
}
export function markGuideSeen(audience: string) {
  try { localStorage.setItem(KEY(audience), String(GUIDE_VERSION)); } catch { /* private mode */ }
}

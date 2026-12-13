// "Como funciona": the step-by-step guides for the worker and for the company. Plain data, so screens and tests share it.

export type GuideIcon =
  | "user" | "search" | "send" | "badge" | "bell" | "qr" | "logout" | "wallet" | "star"
  | "building" | "megaphone" | "users" | "door" | "receipt" | "chart" | "shield" | "map" | "siren" | "learn";

export type GuideStep = { icon: GuideIcon; title: string; text: string; tips?: string[] };
export type Guide = { audience: "pro" | "company"; title: string; intro: string; steps: GuideStep[]; good: string[]; news: string[] };

/** Raise when the guides gain something people already using the app should see: the home card shows again with "news". */
export const GUIDE_VERSION = 4;

export function workerGuide(entryHours: number): Guide {
  return {
    audience: "pro",
    title: "Como funciona para quem trabalha",
    intro: "Do cadastro até o dinheiro na conta: veja cada passo de um trabalho pela GiraJob.",
    steps: [
      { icon: "user", title: "Complete o seu cadastro", text: "Em 4 passos: seus dados, as funções que você faz, uma selfie com o RG ou a CNH, e a sua chave Pix. A GiraJob confere e libera a conta (só para maiores de 18 anos).", tips: ["A selfie vira a foto do perfil e é ela que a empresa vê: rosto de frente e bem iluminado", "A câmera tira a foto sozinha; se demorar, toque em Tirar foto", "Marque todas as funções que você sabe fazer"] },
      { icon: "search", title: "Encontre vagas", text: "Em Explorar aparecem as vagas dentro do seu raio (você escolhe em Disponibilidade; sem escolher, 50 km), em lista ou no mapa. Quando sai uma vaga nova da sua função, você recebe um aviso no celular.", tips: ["Viajando? Toque em Usar onde estou agora e veja as vagas da cidade em que você está", "Mudou de cidade de vez? Atualize o endereço no Perfil"] },
      { icon: "map", title: "Vagas em outras cidades", text: "Para ver vagas longe do seu raio, arraste o mapa ou toque em Mostrar todas. Para se candidatar a uma delas, confirme que estará na cidade no dia do evento, por sua conta.", tips: ["A empresa vê a distância e o seu compromisso, e decide se contrata", "Se você já estiver na cidade ao se candidatar, a empresa vê Está na cidade do evento agora"] },
      { icon: "send", title: "Candidate-se", text: "Escolha o cargo e toque em Quero esta vaga. Você pode ter mais de uma vaga no mesmo dia, desde que haja pelo menos 1 hora entre o fim de uma e o começo da outra.", tips: ["Vaga preenchida? Sua candidatura continua ativa caso alguém desista", "Se o evento começar sem você ser chamado, a candidatura é encerrada e você é avisado", "A empresa pode colocar você na reserva: fique de olho nos avisos"] },
      { icon: "badge", title: "A empresa contrata você", text: "Quando a empresa aceita, chega o aviso Você foi contratado e o trabalho aparece na sua Agenda, com local, horário e diária.", tips: ["Na Agenda ficam o endereço exato, o QR Code e o código de entrada"] },
      { icon: "learn", title: "Leia o treinamento", text: "Se a empresa mandou um material (como usar o sistema do caixa, postos da segurança…), aparece Treinamento: 1 pendente na Agenda e chega um aviso. Abra, leia ou assista e toque em Li e estou ciente.", tips: ["Ficou com dúvida? Toque em Tenho uma dúvida: a resposta chega no seu celular", "Ninguém é barrado por isso, mas a empresa vê quem leu"] },
      { icon: "bell", title: "Confirme a sua presença", text: "Na véspera chega o pedido Confirme sua presença. Responda dentro do prazo: quem não responde perde a vaga para a lista de reserva.", tips: ["Não vai poder ir? Toque em Não vou poder ir na Agenda o quanto antes: outra pessoa é chamada. Com menos de 24 h fica no histórico", "A empresa pode mandar recados, como chegar mais cedo", "Se a empresa dispensar você antes da entrada, você é avisado e isso não conta como falta"] },
      { icon: "siren", title: "Chamados urgentes e reserva", text: "Com o evento já começado, a empresa pode precisar de gente na hora. Chega um aviso Chamado urgente (ou um link no WhatsApp): quem aceitar primeiro fica com a vaga e já entra confirmado, com o horário de chegada do chamado.", tips: ["Na lista de reserva, você está de prontidão: a empresa pode contratar você direto, com o aviso Precisamos de você agora", "Não pode ir? Toque em Não posso ir no aviso: a vaga volta e isso não conta contra você", "Para aceitar um chamado, o cadastro precisa estar aprovado"] },
      { icon: "qr", title: "Chegou: Cheguei e portaria", text: `O "Cheguei" abre ${entryHours} ${entryHours === 1 ? "hora" : "horas"} antes do seu horário. No local, toque em Cheguei no celular: isso marca o horário da sua chegada. Depois vá até a portaria e valide a entrada com o rosto, o QR ou o seu código de 6 números.`, tips: ["O atraso conta pela chegada, não pela fila da portaria", "Celular sem bateria? A portaria registra conferindo o seu documento", "Quem não chega fica com falta"] },
      { icon: "logout", title: "Na saída, registre a saída", text: "Ao terminar, registre a saída pelo celular ou na portaria. Se esquecer, o sistema fecha no horário de término do evento.", tips: ["Precisou ir embora antes do fim? Toque em Preciso sair antes e conte o motivo: a empresa é avisada e a saída é feita na portaria. Sem completar o dia, a empresa decide sobre a diária", "O botão Registrar saída abre nos últimos 30 minutos do evento", "Se a empresa mandar você embora, ela informa se paga ou não, e você recebe um aviso com o motivo. Discorda? Fale com a GiraJob pela Ajuda"] },
      { icon: "wallet", title: "Receba o pagamento", text: "A diária é paga por Pix (ou em dinheiro) pela empresa, ou pela GiraJob, conforme a vaga. Acompanhe em Ganhos. Não caiu? Toque em Não recebi e a empresa é avisada.", tips: ["Quando a empresa paga direto, a taxa de uso da GiraJob fica com você: pague pelo Pix que aparece no app para continuar se candidatando"] },
      { icon: "star", title: "Avalie e seja avaliado", text: "Depois da saída, você tem 7 dias para dar estrelas à empresa. Ela também avalia você: boas avaliações e nenhuma falta colocam você na frente nas próximas escolhas. As notas recebidas não aparecem para você." },
    ],
    good: ["Chegue no horário e registre a entrada", "Confirme a presença sempre", "Ative os avisos no celular para não perder chamados urgentes", "Mantenha o Pix atualizado no Perfil", "Dúvidas: Fale com a GiraJob"],
    news: [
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
      { icon: "building", title: "Cadastre a empresa", text: "CNPJ (ou CPF), endereço e logo. A GiraJob aprova o cadastro e você escolhe um plano, ou compra vagas avulsas, em Financeiro.", tips: ["Em Acessos da equipe, crie o login de quem trabalha com você (portaria, vagas, financeiro); dá para limitar um gerente a algumas funções e eventos", "Em Minha equipe ficam seus favoritos e equipes, para convidar direto para as próximas vagas"] },
      { icon: "megaphone", title: "Publique a vaga", text: "Coloque o evento, os cargos (garçom, bartender, segurança…), quantas pessoas, a diária e o horário de entrada de cada cargo, o ponto de check-in no mapa e as formas de entrada aceitas.", tips: ["A GiraJob confere cada vaga nova em até 12 horas", "Depois de aprovada, quem faz aquela função por perto recebe um aviso"] },
      { icon: "users", title: "Escolha a equipe", text: "Veja cada candidato com selfie, selo de avaliação (Bem avaliado, Avaliações mistas ou Poucas avaliações), trabalhos concluídos, alerta de falta e a distância até o evento. Contrate um por um, use Contratar todos (pela ordem de candidatura, até acabarem as vagas) ou ponha na reserva. Convide quem já é da Sua equipe ou dos favoritos.", tips: ["Candidato de outra cidade aparece com a distância e o compromisso de estar lá no dia; quem já está na cidade aparece em verde", "Deixe de 15% a 20% a mais na reserva (3 ou 4 para 20 vagas), de preferência gente que você já conhece", "Antes do início, se alguém sai, a reserva é chamada sozinha; para mais gente, amplie o cargo"] },
      { icon: "learn", title: "Treine a equipe", text: "Em Treinamentos, suba um PDF, um vídeo ou um link e ligue às funções (ex.: Sistema de caixa para Caixa): todo evento com a função já leva o material. Ou anexe um arquivo só para uma vaga, na página da vaga em Anexar arquivo. Quem está contratado recebe um aviso; sem arquivo, ninguém recebe nada.", tips: ["Na vaga você vê quem abriu, quem marcou ciente e quem tem dúvida, com destaque para quem está na 1ª vez com vocês", "Qualquer pessoa da equipe com acesso a vagas ou portaria pode responder as dúvidas", "Na portaria aparece quem não abriu ou tem dúvida, para resolver na chegada"] },
      { icon: "bell", title: "Acompanhe até o dia", text: "Na página da vaga, Equipe contratada mostra a foto de cada pessoa (toque para ver o histórico) e as etapas mostram quem confirmou presença. Lembre quem não confirmou, dispense quem não vai mais e mande mensagens para a equipe (ex.: o evento vai começar mais cedo).", tips: ["Dá para dispensar até a pessoa entrar, mesmo com o evento começado; depois da entrada, registre a saída na portaria", "Quem é dispensado é avisado e isso não conta contra a pessoa"] },
      { icon: "door", title: "Portaria: entrada e saída", text: `Abra a Portaria no celular. A entrada é liberada ${entryHours} ${entryHours === 1 ? "hora" : "horas"} antes do horário de cada pessoa, pelo rosto, QR, código de 6 números ou, em último caso, manualmente conferindo RG ou CNH. O "Cheguei" do celular marca a chegada de cada pessoa e mostra quem está na porta esperando.`, tips: ["Dê acesso só à portaria para quem fica na entrada (Acessos da equipe)", "Atrasos de mais de 15 minutos aparecem em destaque e você é avisado", "Quem esquecer de registrar a saída sai automaticamente no fim do evento", "A saída normal é um toque em Saída. Só em casos isolados use Antes do fim: Liberar sem pagamento, Dispensar sem pagamento (com motivo) ou Dispensar e pagar. Sem pagamento, também não há taxa da GiraJob"] },
      { icon: "siren", title: "Faltou gente com o evento começado", text: "Toque em Chamar substituto na página da vaga (a partir de 3 horas antes do início). Escolha a função, quantas pessoas e até que horas devem chegar, e chame: quem se candidatou, sua reserva, seus favoritos e quem já trabalhou com você. Os primeiros que aceitarem entram contratados e confirmados.", tips: ["Gere o link e mande no WhatsApp: qualquer profissional aprovado que abrir pode aceitar", "Anunciar perto do evento avisa os profissionais da função a até 20 km", "Marcou só gente da reserva? Contratar direto, sem esperar resposta; quem não puder toca em Não posso ir e você é avisado", "Substitutos são vagas a mais: ninguém da equipe é dispensado sozinho"] },
      { icon: "receipt", title: "Pague a equipe", text: "Em Pagamentos sai a lista de quem trabalhou, com a chave Pix de cada pessoa. Pague e marque como pago, ou deixe a GiraJob pagar: você faz um depósito e a GiraJob repassa.", tips: ["Se alguém disser Não recebi, você responde ali mesmo com o comprovante"] },
      { icon: "chart", title: "Controle no Financeiro", text: "Veja por mês os eventos, o custo de cada equipe, o que já foi pago e a sua mensalidade com a GiraJob. Relatórios mostram o resultado de cada evento.", tips: ["Quem saiu sem pagamento não entra na lista nem no custo"] },
      { icon: "star", title: "Avalie a equipe", text: "Dê estrelas a quem trabalhou, registre ocorrências ou elogios, adicione os melhores à Sua equipe ou marque Não trabalhar mais.", tips: ["Você tem 7 dias depois do evento para avaliar", "Mensagem para a equipe depois do evento vai para Quem trabalhou (ex.: o pagamento sai amanhã)", "Encerrar o evento pede confirmação e não dá para reabrir: faça quando tudo estiver resolvido"] },
    ],
    good: ["Publique com antecedência", "Deixe gente na reserva", "Confira as confirmações na véspera", "Abra a Portaria antes do horário", "Pague no prazo combinado"],
    news: [
      "Treinamentos: mande PDF, vídeo ou link para a equipe e veja quem leu, quem marcou ciente e quem tem dúvida",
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

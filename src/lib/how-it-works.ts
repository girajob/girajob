// "Como funciona": the step-by-step guides for the worker and for the company. Plain data, so screens and tests share it.

export type GuideIcon =
  | "user" | "search" | "send" | "badge" | "bell" | "qr" | "logout" | "wallet" | "star"
  | "building" | "megaphone" | "users" | "door" | "receipt" | "chart" | "shield";

export type GuideStep = { icon: GuideIcon; title: string; text: string; tips?: string[] };
export type Guide = { audience: "pro" | "company"; title: string; intro: string; steps: GuideStep[]; good: string[] };

export function workerGuide(entryHours: number): Guide {
  return {
    audience: "pro",
    title: "Como funciona para quem trabalha",
    intro: "Do cadastro até o dinheiro na conta: veja cada passo de um trabalho pela GiraJob.",
    steps: [
      { icon: "user", title: "Complete o seu cadastro", text: "Em 4 passos: seus dados, as funções que você faz, uma selfie com o RG ou a CNH, e a sua chave Pix. A GiraJob confere e libera a conta (só para maiores de 18 anos).", tips: ["A selfie vira a foto do perfil: rosto de frente e bem iluminado", "Marque todas as funções que você sabe fazer"] },
      { icon: "search", title: "Encontre vagas", text: "Em Explorar você vê as vagas perto de você, em lista ou no mapa. Quando sai uma vaga nova da sua função, você recebe um aviso no celular." },
      { icon: "send", title: "Candidate-se", text: "Escolha o cargo e toque em Quero esta vaga. Você pode ter mais de uma vaga no mesmo dia, desde que haja pelo menos 1 hora entre o fim de uma e o começo da outra." },
      { icon: "badge", title: "A empresa contrata você", text: "Quando a empresa aceita, chega o aviso Você foi contratado e o trabalho aparece na sua Agenda, com local, horário e diária." },
      { icon: "bell", title: "Confirme a sua presença", text: "Na véspera chega o pedido Confirme sua presença. Responda dentro do prazo: quem não responde perde a vaga para a lista de reserva.", tips: ["Não vai poder ir? Desista pela Agenda o quanto antes: assim outra pessoa é chamada", "A empresa pode mandar recados, como chegar mais cedo"] },
      { icon: "qr", title: "Chegou: Cheguei e portaria", text: `O "Cheguei" abre ${entryHours} ${entryHours === 1 ? "hora" : "horas"} antes do seu horário. No local, toque em Cheguei no celular: isso marca o horário da sua chegada. Depois vá até a portaria e valide a entrada com o rosto, o QR ou o seu código de 6 números.`, tips: ["O atraso conta pela chegada, não pela fila da portaria", "Celular sem bateria? A portaria registra conferindo o seu documento", "Quem não chega fica com falta"] },
      { icon: "logout", title: "Na saída, registre a saída", text: "Ao terminar, registre a saída pelo celular ou na portaria. Se esquecer, o sistema fecha no horário de término do evento." },
      { icon: "wallet", title: "Receba o pagamento", text: "A diária é paga por Pix (ou em dinheiro) pela empresa, ou pela GiraJob, conforme a vaga. Acompanhe em Ganhos. Não caiu? Toque em Não recebi e a empresa é avisada.", tips: ["Quando a empresa paga direto, a taxa de uso da GiraJob fica com você: pague pelo Pix que aparece no app para continuar se candidatando"] },
      { icon: "star", title: "Avalie e seja avaliado", text: "Depois da saída, você tem 7 dias para dar estrelas à empresa. Ela também avalia você: boas notas e nenhuma falta colocam você na frente nas próximas escolhas." },
    ],
    good: ["Chegue no horário e registre a entrada", "Confirme a presença sempre", "Mantenha o Pix atualizado no Perfil", "Dúvidas: Fale com a GiraJob"],
  };
}

export function companyGuide(entryHours: number): Guide {
  return {
    audience: "company",
    title: "Como funciona para a sua empresa",
    intro: "Da vaga publicada à equipe paga: veja cada passo de um evento pela GiraJob.",
    steps: [
      { icon: "building", title: "Cadastre a empresa", text: "CNPJ (ou CPF), endereço e logo. A GiraJob aprova o cadastro e você escolhe um plano, ou compra vagas avulsas, em Financeiro." },
      { icon: "megaphone", title: "Publique a vaga", text: "Coloque o evento, os cargos (garçom, bartender, segurança…), quantas pessoas, a diária e o horário de entrada de cada cargo, o ponto de check-in no mapa e as formas de entrada aceitas.", tips: ["A GiraJob confere cada vaga nova em até 12 horas", "Depois de aprovada, quem faz aquela função por perto recebe um aviso"] },
      { icon: "users", title: "Escolha a equipe", text: "Veja os candidatos com notas, trabalhos concluídos e alertas de falta. Contrate, recuse ou ponha na reserva. Convide quem já é da Sua equipe ou dos favoritos.", tips: ["Faltou gente? A lista de reserva é chamada sozinha", "Precisa de mais gente? Amplie o cargo e quem está na reserva é chamado primeiro"] },
      { icon: "bell", title: "Acompanhe até o dia", text: "Nas etapas da contratação você vê quem confirmou presença. Lembre quem não confirmou, dispense quem não vai mais e mande mensagens para a equipe (ex.: o evento vai começar mais cedo)." },
      { icon: "door", title: "Portaria: entrada e saída", text: `Abra a Portaria no celular. A entrada é liberada ${entryHours} ${entryHours === 1 ? "hora" : "horas"} antes do horário de cada pessoa, pelo rosto, QR, código de 6 números ou, em último caso, manualmente conferindo RG ou CNH. O "Cheguei" do celular marca a chegada de cada pessoa e mostra quem está na porta esperando.`, tips: ["Dê acesso só à portaria para quem fica na entrada (Acessos da equipe)", "Atrasos de mais de 15 minutos aparecem em destaque e você é avisado", "Quem esquecer de registrar a saída sai automaticamente no fim do evento"] },
      { icon: "receipt", title: "Pague a equipe", text: "Em Pagamentos sai a lista de quem trabalhou, com a chave Pix de cada pessoa. Pague e marque como pago, ou deixe a GiraJob pagar: você faz um depósito e a GiraJob repassa.", tips: ["Se alguém disser Não recebi, você responde ali mesmo com o comprovante"] },
      { icon: "chart", title: "Controle no Financeiro", text: "Veja por mês os eventos, o custo de cada equipe, o que já foi pago e a sua mensalidade com a GiraJob. Relatórios mostram o resultado de cada evento." },
      { icon: "star", title: "Avalie a equipe", text: "Dê estrelas a quem trabalhou, registre ocorrências ou elogios, adicione os melhores à Sua equipe ou marque Não trabalhar mais." },
    ],
    good: ["Publique com antecedência", "Confira as confirmações na véspera", "Abra a Portaria antes do horário", "Pague no prazo combinado"],
  };
}

const KEY = (audience: string) => `girajob.como-funciona.visto.${audience}`;
/** Whether the welcome card was dismissed on this device. */
export function guideSeen(audience: string): boolean {
  try { return localStorage.getItem(KEY(audience)) === "1"; } catch { return true; }
}
export function markGuideSeen(audience: string) {
  try { localStorage.setItem(KEY(audience), "1"); } catch { /* private mode */ }
}

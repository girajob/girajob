// Worker terms text (draft approved by GiraJob; legal review pending). Summary shown at the last sign-up step,
// full text on the public page /termos. Changing the text in a way people must accept again = bump TERMS_VERSION.

export const TERMS_SUMMARY: { title: string; text: string }[] = [
  { title: "A GiraJob aproxima você das vagas", text: "Mostramos oportunidades de freela em eventos, bares e restaurantes e como está o mercado, para você escolher onde trabalhar e fazer um extra." },
  { title: "Quem contrata é a empresa", text: "A GiraJob não é a sua empregadora. Cada trabalho é combinado entre você e a empresa que te contratou." },
  { title: "Você escolhe", text: "Não existe obrigação de aceitar vagas nem número mínimo de trabalhos." },
  { title: "Cadastro verdadeiro", text: "Seus dados, sua selfie e seu documento são conferidos antes de liberar a conta. Só para maiores de 18 anos." },
  { title: "Confirmou, compareça", text: "A empresa conta com você. Faltas, atrasos e desistências em cima da hora ficam no seu histórico e podem limitar o seu acesso." },
  { title: "Entrada e saída registradas", text: "Toda entrada e saída do evento fica registrada, pelo celular, QR, código, rosto ou portaria. É assim que se prova que você trabalhou." },
  { title: "Pagamento combinado", text: "O valor da diária aparece na vaga antes de você se candidatar. A taxa de uso da GiraJob só é cobrada de quem trabalhou." },
  { title: "Respeito nos dois sentidos", text: "Você avalia a empresa e a empresa avalia você. Problemas podem ser registrados pelos dois lados." },
  { title: "Seus dados, protegidos", text: "CPF, endereço e chave Pix só aparecem para quem precisa, quando precisa. O rosto só é usado se você autorizar, e pode ser apagado quando quiser." },
];

export const TERMS_FULL: { title: string; items: string[] }[] = [
  { title: "1. O que é a GiraJob", items: [
    "A GiraJob é uma plataforma de tecnologia que reúne vagas de trabalho temporário (freela) em eventos, bares, restaurantes e similares. Ela também mostra informações de mercado, como valores praticados e funções mais procuradas.",
    "O papel da GiraJob é aproximar trabalhadores e empresas, organizar a candidatura, a contratação, o controle de acesso e o registro de presença, e dar transparência ao processo.",
    "A GiraJob não presta os serviços anunciados e não dirige o seu trabalho. Quem define a tarefa, o local, o horário e o valor de cada vaga é a empresa.",
  ] },
  { title: "2. Sem vínculo de emprego com a GiraJob", items: [
    "Usar a GiraJob não cria vínculo de emprego, sociedade ou representação entre você e a GiraJob.",
    "Cada trabalho é uma relação direta entre você e a empresa que te contratou, nas condições publicadas na vaga.",
    "Você é livre para se candidatar ou não, para trabalhar em outras plataformas e para recusar convites. Não há exclusividade nem quantidade mínima de trabalhos.",
  ] },
  { title: "3. Cadastro e validação", items: [
    "Para usar a GiraJob você precisa ter 18 anos ou mais e informar dados verdadeiros: nome, CPF, data de nascimento, celular, cidade, selfie e documento oficial com foto (RG ou CNH).",
    "A GiraJob confere o cadastro antes de liberar as candidaturas e pode pedir novos documentos ou recusar o cadastro quando não conseguir confirmar a sua identidade.",
    "A conta é pessoal. Não é permitido emprestar a conta, trabalhar no lugar de outra pessoa ou mandar alguém no seu lugar.",
    "Você deve manter seus dados atualizados, principalmente a foto, o celular e a chave Pix.",
  ] },
  { title: "4. Vagas, candidatura e contratação", items: [
    "Cada vaga informa a função, a data, os horários, o local aproximado e o valor da diária antes da candidatura. O endereço exato aparece para quem for contratado.",
    "Candidatar-se não garante a vaga. A escolha é da empresa.",
    "Você não pode ter duas contratações com horários que se sobreponham. O sistema exige um intervalo mínimo entre um trabalho e outro.",
    "Se a empresa mudar a data ou o horário do evento, você é avisado. Se o novo horário não servir, você pode desistir sem penalidade, desde que avise pelo app.",
    "A empresa pode dispensar um contratado antes do início, informando o motivo. A dispensa feita pela empresa não conta contra você.",
  ] },
  { title: "5. Presença e assiduidade", items: [
    "Ao ser contratado, você assume o compromisso de comparecer no horário combinado.",
    "A GiraJob pode pedir a confirmação de presença antes do evento. Quem não confirma no prazo pode ser substituído por alguém da lista de reserva.",
    "Faltas, atrasos e desistências com menos de 24 horas ficam registrados no seu histórico, que as empresas consultam ao escolher a equipe.",
    "Faltas repetidas podem levar a advertência, suspensão temporária ou bloqueio da conta (item 9).",
  ] },
  { title: "6. Controle de acesso e registro de entrada e saída", items: [
    "Toda entrada e saída do evento é registrada pela GiraJob: localização do celular no local, QR, código de 6 números, reconhecimento do rosto ou registro manual na portaria com documento.",
    "A entrada abre algumas horas antes do seu horário. Quem não registra a saída tem a saída registrada automaticamente no horário de término do evento.",
    "Esses registros servem para provar que você trabalhou, calcular o pagamento, liberar avaliações e dar segurança ao local.",
    "O reconhecimento do rosto é opcional e depende da sua autorização expressa. A GiraJob guarda só uma representação numérica do rosto, não a foto, e você pode apagá-la a qualquer momento.",
    "A localização é usada somente no momento de registrar a entrada e a saída. A GiraJob não acompanha onde você está fora disso.",
  ] },
  { title: "7. Pagamento e taxa de uso", items: [
    "O valor da diária é definido pela empresa e informado na vaga. Bônus combinados com a empresa aparecem no seu extrato.",
    "O pagamento é feito pela empresa, diretamente na sua chave Pix, ou pela GiraJob quando a empresa contratar esse serviço. A forma aparece na vaga ou no extrato.",
    "A GiraJob cobra uma taxa de uso somente de quem trabalhou, informada no app antes da candidatura. Quando a empresa paga direto, a taxa fica em aberto até você pagá-la.",
    "Com taxa em aberto, novas candidaturas e entradas podem ficar bloqueadas até o pagamento. Você é avisado antes.",
    "Se não receber o pagamento, use \"Não recebi\" no app. A empresa responde e, se não resolver, a GiraJob analisa o caso.",
  ] },
  { title: "8. Avaliações e ocorrências", items: [
    "Depois do trabalho, você avalia a empresa e a empresa avalia você. As avaliações devem ser honestas e respeitosas.",
    "As duas partes podem registrar ocorrências (problemas) e elogios. Quem é citado em uma ocorrência tem prazo para responder.",
    "A GiraJob analisa as ocorrências e pode arquivar, advertir, suspender ou bloquear, conforme a gravidade.",
  ] },
  { title: "9. Conduta, suspensão e encerramento", items: [
    "Não é permitido: dar informações falsas, usar a conta de outra pessoa, assediar, discriminar ou agredir qualquer pessoa, trabalhar sob efeito de álcool ou drogas, combinar com a empresa pagamentos por fora para fugir da taxa, ou usar a GiraJob para qualquer fim ilegal.",
    "Descumprir estes termos pode levar a advertência, suspensão temporária ou bloqueio definitivo da conta. Você é informado do motivo.",
    "Você pode encerrar a sua conta quando quiser, desde que não tenha trabalhos agendados nem pendências em aberto.",
  ] },
  { title: "10. Dados pessoais", items: [
    "A GiraJob trata seus dados conforme a Lei Geral de Proteção de Dados (Lei 13.709/2018).",
    "CPF e chave Pix só são mostrados à empresa que te contratou, na lista de presença e no pagamento. Endereço completo e documento nunca são mostrados às empresas.",
    "Você pode pedir acesso, correção ou exclusão dos seus dados pelo \"Fale com a GiraJob\". Alguns registros (presença, pagamentos) precisam ser guardados pelo prazo da lei.",
  ] },
  { title: "11. Responsabilidades", items: [
    "A GiraJob se esforça para manter a plataforma disponível e as informações corretas, mas não garante que sempre haverá vagas nem um ganho mínimo.",
    "As condições de trabalho no local, a segurança do ambiente e o pagamento combinado são de responsabilidade da empresa que contratou. A GiraJob ajuda a registrar e a resolver problemas pelo app.",
  ] },
  { title: "12. Mudanças nos termos", items: [
    "A GiraJob pode atualizar estes termos. Quando isso acontecer, você é avisado e precisa aceitar a nova versão para continuar usando o app.",
  ] },
  { title: "13. Foro", items: [
    "Estes termos seguem a lei brasileira. Quando a lei garantir, vale o foro do seu domicílio.",
  ] },
];

/** Terms for companies: how GiraJob charges (packages of people, 0183). Shown on /termos under "Para empresas". */
export const COMPANY_TERMS: { title: string; items: string[] }[] = [
  {
    title: "Como a GiraJob cobra a empresa",
    items: [
      "A empresa paga pelas pessoas que trabalharem nos seus eventos. Conta como uma pessoa quem teve a entrada registrada no evento. Quem faltou não conta, e quem trabalha vários dias no mesmo evento conta uma vez.",
      "A empresa pode comprar pacotes de pessoas antes, pagos por Pix. O pacote vira um saldo, usado a cada pessoa que entra, sempre do saldo que vence primeiro.",
      "O saldo vale 12 meses a partir do pagamento e não é devolvido em dinheiro. A GiraJob avisa 60 dias antes de uma parte do saldo vencer.",
      "Sem saldo, ou quando o saldo acaba durante um evento, o evento continua normalmente. As pessoas a mais são cobradas depois do evento, pelo menor valor: o preço por pessoa do último pacote comprado (ou o preço sem pacote, se nunca comprou), ou um pacote, se sair mais barato. Nesse caso, o que sobrar do pacote vira saldo.",
      "A cobrança das pessoas a mais vence em 5 dias. Se não for paga em até 7 dias depois do vencimento, a empresa não consegue publicar novas vagas até pagar.",
      "Ao comprar um pacote, ele quita primeiro as pessoas que estiverem em aberto. O restante entra no saldo.",
      "O pagamento das diárias aos profissionais é feito pela empresa, diretamente a cada um, e não faz parte do pacote.",
      "Os preços podem mudar para as próximas compras. O que já foi comprado mantém o valor pago.",
    ],
  },
];

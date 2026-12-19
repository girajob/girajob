/** "Seu primeiro evento": the company's path from sign-up to the first event paid and reviewed. */
export type FirstStepsData = {
  show?: boolean;
  approval: string | null; plan: boolean; job_id: string | null;
  job_state: "nenhuma" | "rascunho" | "em_analise" | "recusada" | "publicada";
  hired: boolean; entered: boolean; paid: boolean; reviewed: boolean;
};

export type StepLink = { to: string; params?: Record<string, string> | undefined };
export type Step = { key: string; title: string; text: string; done: boolean; waiting?: string | undefined; action?: { label: string; link: StepLink } | undefined };

export function firstSteps(d: FirstStepsData): Step[] {
  const job: StepLink | undefined = d.job_id ? { to: "/contratante/vagas/$id", params: { id: d.job_id } } : undefined;
  const approved = d.approval === "aprovada";
  return [
    {
      key: "cadastro", title: "Cadastro aprovado", done: approved,
      text: approved ? "A GiraJob conferiu sua empresa." : d.approval === "recusada"
        ? "A GiraJob pediu um ajuste no cadastro da empresa. Veja o motivo e corrija."
        : "A GiraJob confere os dados da empresa. Enquanto isso, você já pode montar a vaga.",
      waiting: approved || d.approval === "recusada" ? undefined : "Em análise",
      action: d.approval === "recusada" ? { label: "Ver dados da empresa", link: { to: "/contratante/empresa" } } : undefined,
    },
    {
      key: "plano", title: "Escolher como pagar a GiraJob", done: d.plan,
      text: "Veja os planos e escolha o que combina com a quantidade de eventos que você faz.",
      action: { label: "Ver planos", link: { to: "/contratante/plano" } },
    },
    {
      key: "vaga", title: "Publicar sua primeira vaga", done: d.job_state === "publicada",
      text: d.job_state === "em_analise" ? "Sua vaga foi enviada. A GiraJob confere e publica; os profissionais perto recebem o aviso."
        : d.job_state === "recusada" ? "A GiraJob pediu um ajuste na vaga. Abra para ver o motivo."
        : "Diga a data, o local, as funções, quantas pessoas e quanto paga por dia.",
      waiting: d.job_state === "em_analise" ? "Em análise" : undefined,
      action: d.job_state === "nenhuma" ? { label: "Criar vaga", link: { to: "/contratante/vagas/nova" } }
        : d.job_state === "publicada" || !job ? undefined : { label: "Abrir a vaga", link: job },
    },
    {
      key: "contratar", title: "Escolher e contratar a equipe", done: d.hired,
      text: "Na vaga, veja quem se candidatou (foto, avaliação, experiência) e toque em Contratar. A pessoa confirma presença antes do evento.",
      action: job && !d.hired ? { label: "Ver candidatos", link: job } : undefined,
    },
    {
      key: "entrada", title: "Receber a equipe no dia", done: d.entered,
      text: "No dia, abra a Portaria: cada pessoa mostra o QR ou o código e você registra a entrada e a saída.",
      action: !d.entered ? { label: "Abrir a portaria", link: { to: "/portaria" } } : undefined,
    },
    {
      key: "pagar", title: "Pagar e avaliar a equipe", done: d.paid && d.reviewed,
      text: "Depois do evento, pague cada pessoa (a lista com o Pix fica pronta) e avalie quem trabalhou. Quem você avaliou bem pode virar sua equipe fixa.",
      action: !d.paid ? { label: "Ir para Pagamentos", link: { to: "/contratante/pagamentos" } }
        : !d.reviewed && job ? { label: "Avaliar equipe", link: { to: "/contratante/vagas/$id/avaliar", params: { id: d.job_id! } } } : undefined,
    },
  ];
}

export function stepsProgress(steps: Step[]): { done: number; total: number; next: Step | undefined; finished: boolean } {
  const done = steps.filter((s) => s.done).length;
  return { done, total: steps.length, next: steps.find((s) => !s.done), finished: done === steps.length };
}

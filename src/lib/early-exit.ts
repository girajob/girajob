/** Leaving before the end, after the gate let the person in. Mirrors end_work_early (0126). */
export type ExitChoice = "turno" | "liberado_sem_pagamento" | "dispensado_sem_pagamento" | "dispensado_pago";

export const EXIT_CHOICES: { id: ExitChoice; title: string; text: string; pays: boolean; needsReason: boolean }[] = [
  { id: "turno", title: "Saída normal", text: "Trabalhou o combinado. Recebe a diária.", pays: true, needsReason: false },
  { id: "liberado_sem_pagamento", title: "Liberar sem pagamento", text: "Precisou ir embora e não completou o dia. Não recebe a diária.", pays: false, needsReason: false },
  { id: "dispensado_sem_pagamento", title: "Dispensar sem pagamento", text: "Algo deu errado e você mandou embora. Não recebe; escreva o motivo.", pays: false, needsReason: true },
  { id: "dispensado_pago", title: "Dispensar e pagar", text: "Você mandou embora, mas paga a diária.", pays: true, needsReason: false },
];

export const EXIT_LABEL: Record<string, string> = {
  liberado_sem_pagamento: "Liberado sem pagamento",
  dispensado_sem_pagamento: "Dispensado sem pagamento",
  dispensado_pago: "Dispensado com pagamento",
};

export const exitPays = (outcome: string | null | undefined) => outcome !== "liberado_sem_pagamento" && outcome !== "dispensado_sem_pagamento";

export function exitReady(choice: ExitChoice | null, note: string) {
  if (!choice) return false;
  const c = EXIT_CHOICES.find((x) => x.id === choice)!;
  return !c.needsReason || note.trim().length >= 3;
}

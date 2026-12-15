// "Modo evento" at the gate: each person is one line with the steps of the day and one next action (tested).
import { kitState, type KitLine } from "./kit";

export type FlowRow = {
  status: string;
  arrived_at: string | null;
  checked_in_at: string | null;
  checked_out_at: string | null;
};
/** null = this person does not close a register; "none" = not closed yet. */
export type RegisterState = "none" | "aguardando" | "aceito" | "contestado" | null;

export type StepKey = "chegou" | "entrou" | "kit" | "caixa" | "saida";
export type Step = { key: StepKey; label: string; state: "feito" | "pendente" | "alerta"; at?: string | null };
export type NextAction = "entrada" | "kit_entregar" | "saida" | "kit_devolver" | null;

export function flowSteps(r: FlowRow, kit: KitLine[] | undefined, reg: RegisterState): Step[] {
  const steps: Step[] = [
    { key: "chegou", label: "Chegou", state: r.arrived_at || r.checked_in_at ? "feito" : r.status === "atrasado" ? "alerta" : "pendente", at: r.arrived_at ?? r.checked_in_at },
    { key: "entrou", label: "Entrou", state: r.checked_in_at ? "feito" : "pendente", at: r.checked_in_at },
  ];
  const ks = kitState(kit ?? []);
  if (ks !== "sem_kit") {
    steps.push({
      key: "kit",
      label: ks === "devolvido" || ks === "devolvido_com_falta" ? "Kit devolvido" : ks === "a_entregar" ? "Kit" : "Kit entregue",
      state: ks === "devolvido_com_falta" ? "alerta" : ks === "a_entregar" ? "pendente" : "feito",
    });
  }
  if (reg) {
    steps.push({
      key: "caixa",
      label: reg === "contestado" ? "Caixa contestado" : reg === "none" ? "Caixa" : reg === "aceito" ? "Caixa aceito" : "Caixa fechado",
      state: reg === "contestado" ? "alerta" : reg === "none" ? "pendente" : "feito",
    });
  }
  steps.push({ key: "saida", label: "Saída", state: r.checked_out_at ? "feito" : "pendente", at: r.checked_out_at });
  return steps;
}

/** What the gate does next with this person: the one big button. */
export function nextAction(r: FlowRow, kit: KitLine[] | undefined): NextAction {
  const ks = kitState(kit ?? []);
  if (!r.checked_in_at) return "entrada";
  if (r.checked_out_at) return ks === "com_a_pessoa" || ks === "aguardando_confirmacao" ? "kit_devolver" : null;
  if (ks === "a_entregar") return "kit_entregar";
  return "saida";
}

/** What still has to happen before letting the person go (shown when "Saída" is tapped). */
export function exitPending(kit: KitLine[] | undefined, reg: RegisterState): ("caixa" | "kit")[] {
  const out: ("caixa" | "kit")[] = [];
  if (reg === "none" || reg === "contestado") out.push("caixa");
  const ks = kitState(kit ?? []);
  if (ks === "com_a_pessoa" || ks === "aguardando_confirmacao") out.push("kit");
  return out;
}

export const NEXT_LABEL: Record<Exclude<NextAction, null>, string> = {
  entrada: "Entrada manual",
  kit_entregar: "Entregar kit",
  saida: "Saída",
  kit_devolver: "Receber kit",
};

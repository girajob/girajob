// Worker sign-up in 4 steps: what is missing at each step (tested in signup.test.ts).
import { isValidCpf } from "./cpf";

/** profiles.onboarding_step keeps the old 7-step scale (1 dados … 7 termos); this is where each value resumes now. */
export const STEP_FROM_OLD: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 2, 5: 3, 6: 3, 7: 4 };

export type SignupForm = {
  full_name: string; phone: string; birth_date: string; cpf: string; city: string; state: string;
  pix_key: string; pix_key_type: string; picked: number; hasSelfie: boolean; hasDoc: boolean; requiredOk: boolean;
};

export function ageOn(birth: string, today = new Date()) {
  const b = new Date(`${birth}T12:00:00`);
  let age = today.getFullYear() - b.getFullYear();
  const m = today.getMonth() - b.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < b.getDate())) age--;
  return age;
}

export function signupProblem(step: number, f: SignupForm, today = new Date()): string | null {
  if (step === 1) {
    if (f.full_name.trim().split(/\s+/).length < 2) return "Informe nome e sobrenome";
    if (f.phone.replace(/\D/g, "").length < 10) return "Celular inválido";
    if (!f.birth_date) return "Informe sua data de nascimento";
    if (ageOn(f.birth_date, today) < 18) return "É preciso ter 18 anos ou mais";
    if (!isValidCpf(f.cpf)) return "CPF inválido. Confira os números.";
    if (!f.city.trim()) return "Informe o CEP ou a cidade";
    if (!/^[A-Za-z]{2}$/.test(f.state)) return "Use a sigla do estado (ex.: SP)";
  }
  if (step === 2 && f.picked === 0) return "Escolha pelo menos uma função";
  if (step === 3) {
    if (!f.hasSelfie) return "Tire a selfie para continuar";
    if (!f.hasDoc) return "Envie a foto do RG ou da CNH";
  }
  if (step === 4) {
    if (!f.pix_key_type || !f.pix_key.trim()) return "Informe a sua chave Pix para receber";
    if (!f.requiredOk) return "Marque os itens obrigatórios para concluir";
  }
  return null;
}

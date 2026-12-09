import { supabase } from "@/integrations/supabase/client";
import { paymentFileProblem } from "@/lib/payment-files";

/** "Fale com a GiraJob": subjects, quick answers and the WhatsApp link. Pure parts tested in support.test.ts. */
export type Audience = "pro" | "company";
export type Topic = "pendencia" | "vendedor" | "indicar" | "pagamento" | "cadastro" | "vagas" | "plano" | "outro";

export const TOPICS: Record<Audience, { id: Topic; label: string }[]> = {
  pro: [
    { id: "pendencia", label: "Pagar taxa em aberto" },
    { id: "pagamento", label: "Pagamento de um trabalho" },
    { id: "vendedor", label: "Quero ser vendedor GiraJob" },
    { id: "indicar", label: "Como indicar amigos" },
    { id: "cadastro", label: "Meu cadastro" },
    { id: "outro", label: "Outro assunto" },
  ],
  company: [
    { id: "vagas", label: "Publicação e análise de vagas" },
    { id: "pagamento", label: "Pagamentos da equipe" },
    { id: "plano", label: "Plano e cobrança" },
    { id: "cadastro", label: "Cadastro da empresa" },
    { id: "outro", label: "Outro assunto" },
  ],
};

export const TOPIC_LABEL: Record<Topic, string> = {
  pendencia: "Taxa em aberto", vendedor: "Quer ser vendedor", indicar: "Como indicar", pagamento: "Pagamento",
  cadastro: "Cadastro", vagas: "Vagas", plano: "Plano", outro: "Outro",
};

export const STATUS_LABEL: Record<string, { label: string; tone: string }> = {
  aberto: { label: "Esperando a GiraJob", tone: "paused" },
  respondido: { label: "Respondido", tone: "published" },
  resolvido: { label: "Resolvido", tone: "closed" },
};

/** Answers shown before writing, so the person may not need to. */
export const FAQ: Record<Audience, { q: string; a: string }[]> = {
  pro: [
    { q: "Como indicar amigos?", a: "No seu perfil, em \"Convide amigos\", toque em Convidar pelo WhatsApp. Quem se cadastrar pelo seu link fica registrado como indicação sua." },
    { q: "Como pagar uma taxa em aberto?", a: "No início do app aparece o valor e a chave Pix da GiraJob. Pague e mande o comprovante aqui embaixo, em \"Escrever para a GiraJob\", com o assunto Pagar taxa em aberto." },
    { q: "Quero ser vendedor GiraJob", a: "Vendedores trazem empresas e trabalhadores e ganham comissão. Escreva para a GiraJob com o assunto \"Quero ser vendedor\" que entramos em contato." },
    { q: "Não recebi um pagamento", a: "Na sua agenda, abra o trabalho e toque em \"Não recebi\". A empresa responde por ali e, se precisar, a GiraJob entra na conversa." },
  ],
  company: [
    { q: "Por que minha vaga está em análise?", a: "A GiraJob confere as vagas novas em até 12 horas antes de entrarem no ar. Você recebe um aviso quando for aprovada." },
    { q: "Como dou acesso para minha equipe?", a: "Em Acessos da equipe você cria um login para cada pessoa e escolhe o que ela pode fazer (portaria, listas, vagas, financeiro, ocorrências)." },
    { q: "Como pago a equipe?", a: "Em Pagamentos você vê quem trabalhou, copia o Pix de cada pessoa e marca como pago. Nos eventos pagos pela GiraJob, você faz um depósito só." },
  ],
};

/** wa.me link to GiraJob with the subject already written. */
export function supportWhatsapp(number: string | null | undefined, topicLabel: string, name?: string | null) {
  let d = (number ?? "").replace(/\D/g, "");
  if (!d) return null;
  if (d.length <= 11) d = `55${d}`;
  const text = `Olá, GiraJob! ${name ? `Sou ${name.trim().split(/\s+/)[0]}. ` : ""}Assunto: ${topicLabel}.`;
  return `https://wa.me/${d}?text=${encodeURIComponent(text)}`;
}

export function supportFilePath(userId: string, requestId: string, name: string, now = Date.now()) {
  const ext = (name.split(".").pop() ?? "bin").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "bin";
  return `${userId}/suporte/${requestId}/${now}.${ext}`;
}

export async function uploadSupportFile(requestId: string, file: File): Promise<string> {
  const problem = paymentFileProblem(file);
  if (problem) throw new Error(problem);
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) throw new Error("Entre na sua conta de novo");
  const path = supportFilePath(u.user.id, requestId, file.name);
  const { error } = await supabase.storage.from("documents").upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw error;
  return path;
}

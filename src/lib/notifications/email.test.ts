// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { emailContent, validEmail } from "./email";
import { dispatchNotice, type Delivery, type DispatchDeps, type Notice } from "./dispatch";

const n = (over: Partial<Notice> = {}): Notice => ({ id: "n1", user_id: "u1", title: "Cadastro aprovado", body: "Já pode <publicar>", link: "/contratante", kind: null, urgent: false, data: {}, email: true, ...over });

function deps(over: Partial<DispatchDeps> = {}) {
  const rows: Delivery[] = [];
  const send = vi.fn(async () => ({ id: "em_1" }));
  const d: DispatchDeps = {
    appUrl: "https://girajob.com.br", prefs: async () => ({ push: true, whatsapp: true }),
    recipient: async () => ({ name: null, phone: null, whatsappOptIn: false }), subscriptions: async () => [],
    removeSubscription: async () => {}, sendPush: async () => ({ status: 201 }), whatsapp: null,
    record: async (r) => { rows.push(r); },
    emailRecipient: async () => ({ email: "ana@x.com", name: "Ana Souza", on: true }), email: { send }, ...over,
  };
  return { d, rows, send };
}

describe("avisos por e-mail", () => {
  it("monta o e-mail com nome, título, texto escapado e link", () => {
    const c = emailContent(n(), "https://girajob.com.br/contratante", "Ana Souza");
    expect(c.subject).toBe("Cadastro aprovado");
    expect(c.html).toContain("Olá, Ana!");
    expect(c.html).toContain("Já pode &lt;publicar&gt;");
    expect(c.text).toContain("https://girajob.com.br/contratante");
    expect(validEmail("a@b.co")).toBe(true);
    expect(validEmail("abc")).toBe(false);
  });
  it("só envia os avisos marcados e respeita quem desligou", async () => {
    const a = deps();
    await dispatchNotice(n(), a.d);
    expect(a.send).toHaveBeenCalledWith("ana@x.com", "Cadastro aprovado", expect.any(String), expect.any(String));
    expect(a.rows.find((r) => r.channel === "email")).toMatchObject({ status: "enviado", provider_message_id: "em_1" });
    const b = deps();
    await dispatchNotice(n({ email: false }), b.d);
    expect(b.send).not.toHaveBeenCalled();
    const c = deps({ emailRecipient: async () => ({ email: "ana@x.com", name: null, on: false }) });
    await dispatchNotice(n(), c.d);
    expect(c.send).not.toHaveBeenCalled();
  });
  it("sem serviço configurado registra e não quebra o push", async () => {
    const a = deps({ email: null });
    await dispatchNotice(n(), a.d);
    expect(a.rows.find((r) => r.channel === "email")).toMatchObject({ status: "sem_inscricao" });
    expect(a.rows.find((r) => r.channel === "push")).toMatchObject({ status: "sem_inscricao" });
  });
});

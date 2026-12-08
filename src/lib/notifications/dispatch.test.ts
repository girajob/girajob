// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { dispatchNotice, type Delivery, type DispatchDeps, type Notice } from "./dispatch";
import { whatsappCost, whatsappNumber, whatsappTemplateFor } from "./kinds";
import { pushStateFor } from "../push";

const notice = (over: Partial<Notice> = {}): Notice => ({
  id: "n1", user_id: "u1", title: "Contratação confirmada!", body: "Festa · Garçom", link: "/profissional/agenda",
  kind: "contratado", urgent: false, data: { cargo: "Garçom", evento: "Festa", data: "10/12/2026 13:00" }, ...over,
});

function setup(over: Partial<DispatchDeps> = {}, optIn = true) {
  const rows: Delivery[] = [];
  const send = vi.fn(async () => ({ messageId: "wamid.1" }));
  const removed: string[] = [];
  const deps: DispatchDeps = {
    appUrl: "https://girajob.example",
    prefs: async () => ({ push: true, whatsapp: true }),
    recipient: async () => ({ name: "Carla Teste", phone: "(11) 99999-0000", whatsappOptIn: optIn }),
    subscriptions: async () => [{ id: "s1", endpoint: "https://fcm.googleapis.com/x", p256dh: "k", auth: "a" }],
    removeSubscription: async (id) => { removed.push(id); },
    sendPush: async () => ({ status: 201 }),
    whatsapp: { send },
    record: async (row) => { rows.push(row); },
    ...over,
  };
  return { deps, rows, send, removed };
}
const by = (rows: Delivery[], channel: string) => rows.filter((r) => r.channel === channel);

describe("envio de avisos", () => {
  it("kind de WhatsApp para quem não deu consentimento: só push", async () => {
    const t = setup({}, false);
    await dispatchNotice(notice(), t.deps);
    expect(t.send).not.toHaveBeenCalled();
    expect(by(t.rows, "whatsapp")).toEqual([]);
    expect(by(t.rows, "push")).toMatchObject([{ status: "enviado" }]);
  });

  it("com consentimento, envia o modelo do kind com nome, cargo, evento, data e link", async () => {
    const t = setup();
    await dispatchNotice(notice(), t.deps);
    expect(t.send).toHaveBeenCalledWith("5511999990000", "girajob_contratado",
      ["Carla", "Garçom", "Festa", "10/12/2026 13:00", "https://girajob.example/profissional/agenda"]);
    expect(by(t.rows, "whatsapp")).toMatchObject([{ status: "enviado", provider_message_id: "wamid.1" }]);
  });

  it("inscrição expirada (410) é apagada e o envio grava 'falhou'", async () => {
    const t = setup({ sendPush: async () => ({ status: 410 }) });
    await dispatchNotice(notice(), t.deps);
    expect(t.removed).toEqual(["s1"]);
    expect(by(t.rows, "push")).toMatchObject([{ status: "falhou" }]);
  });

  it("vagas_novas nunca gera envio de WhatsApp", async () => {
    const t = setup();
    await dispatchNotice(notice({ kind: "vagas_novas", urgent: true }), t.deps);
    expect(t.send).not.toHaveBeenCalled();
    expect(by(t.rows, "whatsapp")).toEqual([]);
    expect(by(t.rows, "push")).toMatchObject([{ status: "enviado" }]);
    expect(whatsappTemplateFor("vagas_novas", true)).toBeNull();
  });

  it("sem o WhatsApp conectado, o push continua e o WhatsApp grava 'sem_inscricao'", async () => {
    const t = setup({ whatsapp: null });
    await dispatchNotice(notice(), t.deps);
    expect(by(t.rows, "push")).toMatchObject([{ status: "enviado" }]);
    expect(by(t.rows, "whatsapp")).toMatchObject([{ status: "sem_inscricao" }]);
  });

  it("erro em um canal não impede o outro", async () => {
    const t = setup({ sendPush: async () => { throw new Error("rede"); } });
    await dispatchNotice(notice(), t.deps);
    expect(by(t.rows, "push")).toMatchObject([{ status: "falhou" }]);
    expect(by(t.rows, "whatsapp")).toMatchObject([{ status: "enviado" }]);
    const w = setup({ whatsapp: { send: async () => { throw new Error("modelo recusado"); } } });
    await dispatchNotice(notice(), w.deps);
    expect(by(w.rows, "push")).toMatchObject([{ status: "enviado" }]);
    expect(by(w.rows, "whatsapp")).toMatchObject([{ status: "falhou" }]);
  });

  it("desistência só vai para o WhatsApp quando faltar menos de 24 h", () => {
    expect(whatsappTemplateFor("empresa_desistencia", false)).toBeNull();
    expect(whatsappTemplateFor("empresa_desistencia", true)).toBe("girajob_empresa_desistencia");
  });

  it("preferência desligada não envia nem registra", async () => {
    const t = setup({ prefs: async () => ({ push: false, whatsapp: false }) });
    expect(await dispatchNotice(notice(), t.deps)).toEqual([]);
    expect(t.send).not.toHaveBeenCalled();
  });

  it("custo estimado do WhatsApp é mensagens × R$ 0,035", () => {
    expect(whatsappCost(200)).toBe(7);
    expect(whatsappCost(3)).toBe(0.105);
  });

  it("número de WhatsApp brasileiro ganha o 55", () => {
    expect(whatsappNumber("(11) 99999-0000")).toBe("5511999990000");
    expect(whatsappNumber("+351 912 345 678")).toBe("351912345678");
    expect(whatsappNumber("123")).toBeNull();
  });

  it("iPhone fora do app instalado pede para adicionar à tela de início", () => {
    const base = { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)", platform: "iPhone", maxTouchPoints: 5, embedded: false, hasPush: false, permission: "default" as const, subscribed: false };
    expect(pushStateFor({ ...base, standalone: false })).toBe("ios-install");
    expect(pushStateFor({ ...base, standalone: true, hasPush: true })).toBe("prompt");
  });
});

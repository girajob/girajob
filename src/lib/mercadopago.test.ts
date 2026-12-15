import { describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import { mpMode, pixOrderBody, readOrder, signatureManifest, signatureParts } from "./mercadopago";

describe("Mercado Pago", () => {
  it("monta o pedido de Pix; no teste o pagador é APRO", () => {
    const b = pixOrderBody({ reference: "abc", amount: 15, description: "Taxa", email: "a@b.com", name: "Ana Souza", mode: "teste" });
    expect(b.total_amount).toBe("15.00");
    expect(b.payer.first_name).toBe("APRO");
    expect(b.transactions.payments[0]!.payment_method).toEqual({ id: "pix", type: "bank_transfer" });
    const p = pixOrderBody({ reference: "abc", amount: 49.9, description: "x", email: "a@b.com", name: "Ana Souza", mode: "producao" });
    expect(p.payer).toEqual({ email: "a@b.com", first_name: "Ana" });
    expect(p.total_amount).toBe("49.90");
    expect(mpMode(undefined)).toBe("teste");
    expect(mpMode(" PRODUCAO ")).toBe("producao");
  });
  it("lê o pedido de volta", () => {
    const waiting = readOrder({ id: "ORD1", status: "action_required", transactions: { payments: [{ status: "action_required", amount: "15.00", payment_method: { qr_code: "000201", qr_code_base64: "b64", ticket_url: "u" } }] } });
    expect(waiting).toMatchObject({ paid: false, closed: false, qrCode: "000201", qrBase64: "b64" });
    const paid = readOrder({ id: "ORD1", status: "processed", status_detail: "accredited", transactions: { payments: [{ status: "processed", amount: "15.00", paid_amount: "15.00" }] } });
    expect(paid).toMatchObject({ paid: true, paidAmount: 15, closed: false });
    expect(readOrder({ status: "expired" })).toMatchObject({ paid: false, closed: true });
  });
  it("confere a assinatura do aviso", () => {
    const parts = signatureParts("ts=1704908010,v1=abc123");
    expect(parts).toEqual({ ts: "1704908010", v1: "abc123" });
    const manifest = signatureManifest("ORD01ABC", "req-1", "1704908010");
    expect(manifest).toBe("id:ord01abc;request-id:req-1;ts:1704908010;");
    const sig = createHmac("sha256", "segredo").update(manifest).digest("hex");
    expect(sig).toHaveLength(64);
  });
});

describe("modo do Mercado Pago escrito de outros jeitos", () => {
  it("aceita acento, maiúscula e espaço", () => {
    expect(mpMode("produção")).toBe("producao");
    expect(mpMode(" PRODUCAO ")).toBe("producao");
    expect(mpMode("\"producao\"")).toBe("producao");
    expect(mpMode("teste")).toBe("teste");
  });
});

import { readBrCode } from "./mercadopago";
describe("código Pix copia e cola", () => {
  it("lê recebedor, cidade, valor e endereço", () => {
    const f = (id: string, v: string) => id + String(v.length).padStart(2, "0") + v;
    const code = f("00", "01") + f("01", "12") + f("26", f("00", "br.gov.bcb.pix") + f("25", "pix-qr.mercadopago.com/instore/o/v2/abc")) +
      f("52", "0000") + f("53", "986") + f("54", "5.00") + f("58", "BR") + f("59", "PAULO VIANA") + f("60", "BELO HORIZONTE") + f("62", f("05", "***")) + "6304ABCD";
    const r = readBrCode(code);
    expect(r.name).toBe("PAULO VIANA");
    expect(r.city).toBe("BELO HORIZONTE");
    expect(r.amount).toBe("5.00");
    expect(r.url).toContain("mercadopago.com");
  });
});

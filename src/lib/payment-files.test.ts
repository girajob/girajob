import { describe, expect, it } from "vitest";
import { paymentFilePath, paymentFileProblem } from "./payment-files";

describe("payment attachments", () => {
  it("accepts photos and PDFs up to 5 MB", () => {
    expect(paymentFileProblem({ size: 1000, type: "image/png" })).toBeNull();
    expect(paymentFileProblem({ size: 1000, type: "application/pdf" })).toBeNull();
    expect(paymentFileProblem({ size: 1000, type: "application/zip" })).toMatch(/foto/);
    expect(paymentFileProblem({ size: 6 * 1024 * 1024, type: "image/jpeg" })).toMatch(/5 MB/);
  });
  it("keeps the file under the uploader's folder, as the database requires", () => {
    const uid = "00000000-0000-0000-0000-0000000000b1";
    expect(paymentFilePath(uid, "pay-1", "Extrato Nubank.PNG", 42)).toBe(`${uid}/pagamentos/pay-1/42.png`);
    expect(paymentFilePath(uid, "pay-1", "sem-extensao", 42)).toMatch(/\/42\.[a-z0-9-]+$/);
  });
});

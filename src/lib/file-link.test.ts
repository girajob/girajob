import { describe, expect, it } from "vitest";
import { isStorageSignedPath, ownDomainFileUrl } from "./file-link";

describe("files under our domain", () => {
  it("troca o endereço do armazenamento pelo nosso", () => {
    const signed = "https://c--x-prod.lovable.cloud/storage/v1/object/sign/documents/u1/treinamentos/m1/manual.pdf?token=abc";
    expect(ownDomainFileUrl(signed)).toBe("/api/public/arquivo?u=" + encodeURIComponent("/storage/v1/object/sign/documents/u1/treinamentos/m1/manual.pdf?token=abc"));
  });
  it("não vira proxy aberto", () => {
    expect(isStorageSignedPath("https://evil.com/x?token=1")).toBe(false);
    expect(isStorageSignedPath("/storage/v1/object/public/x?token=1")).toBe(false);
    expect(isStorageSignedPath("/storage/v1/object/sign/../auth?token=1")).toBe(false);
    expect(isStorageSignedPath("/storage/v1/object/sign/documents/a.pdf")).toBe(false);
    expect(ownDomainFileUrl("https://youtube.com/watch?v=1")).toBe("https://youtube.com/watch?v=1");
  });
});

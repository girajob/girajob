import { describe, expect, it, vi } from "vitest";
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
import { missingRequired, TERMS_VERSION } from "./consents";

const row = (item: string, accepted: boolean, at: string, version = TERMS_VERSION) => ({ item, accepted, accepted_at: at, version });

describe("termos obrigatórios", () => {
  it("pede tudo quando não há aceite", () => {
    expect(missingRequired([])).toEqual(["termos", "privacidade", "maioridade", "localizacao"]);
  });
  it("usa a resposta mais recente de cada item", () => {
    const rows = [
      row("termos", true, "2026-12-01T10:00:00Z"), row("termos", false, "2026-12-02T10:00:00Z"),
      row("privacidade", true, "2026-12-01T10:00:00Z"), row("maioridade", true, "2026-12-01T10:00:00Z"),
      row("localizacao", true, "2026-12-01T10:00:00Z"),
    ];
    expect(missingRequired(rows)).toEqual(["termos"]);
  });
  it("pede de novo quando a versão muda", () => {
    const old = ["termos", "privacidade", "maioridade", "localizacao"].map((i) => row(i, true, "2026-01-01T00:00:00Z", "2026-01"));
    expect(missingRequired(old)).toHaveLength(4);
  });
  it("itens opcionais não bloqueiam", () => {
    const ok = ["termos", "privacidade", "maioridade", "localizacao"].map((i) => row(i, true, "2026-12-01T00:00:00Z"));
    expect(missingRequired([...ok, row("whatsapp_vagas", false, "2026-12-01T00:00:00Z")])).toEqual([]);
  });
});

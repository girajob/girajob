import { describe, expect, it } from "vitest";
import { trainingFilePath, trainingFileProblem, trainingLinkProblem, trainingStatus } from "./training";

describe("treinamento", () => {
  it("aceita PDF até 20 MB e vídeo até 50 MB", () => {
    expect(trainingFileProblem("pdf", { size: 1_000, type: "application/pdf" })).toBeNull();
    expect(trainingFileProblem("pdf", { size: 21 * 1024 * 1024, type: "application/pdf" })).toMatch(/20 MB/);
    expect(trainingFileProblem("video", { size: 60 * 1024 * 1024, type: "video/mp4" })).toMatch(/YouTube/);
    expect(trainingFileProblem("video", { size: 1_000, type: "image/png" })).toMatch(/MP4/);
  });
  it("pede link com https", () => {
    expect(trainingLinkProblem("https://youtu.be/x")).toBeNull();
    expect(trainingLinkProblem("youtu.be/x")).not.toBeNull();
  });
  it("monta o caminho na pasta de quem envia", () => {
    expect(trainingFilePath("u1", "m1", "Manual Caixa.PDF", 5)).toBe("u1/treinamentos/m1/5.pdf");
  });
  it("resume a situação de cada pessoa", () => {
    expect(trainingStatus({ total: 2, opened: 0, acknowledged: 0, open_questions: 0 }).text).toBe("Ainda não abriu");
    expect(trainingStatus({ total: 2, opened: 2, acknowledged: 1, open_questions: 0 }).text).toBe("Abriu, falta o ciente (1/2)");
    expect(trainingStatus({ total: 2, opened: 2, acknowledged: 2, open_questions: 0 }).tone).toBe("ok");
    expect(trainingStatus({ total: 2, opened: 2, acknowledged: 2, open_questions: 1 }).tone).toBe("alert");
  });
});

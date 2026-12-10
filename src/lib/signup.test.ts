import { describe, expect, it } from "vitest";
import { STEP_FROM_OLD, ageOn, signupProblem, type SignupForm } from "./signup";

const ok: SignupForm = { full_name: "Ana Souza", phone: "(31) 99999-0000", birth_date: "1990-05-10", cpf: "529.982.247-25", city: "BH", state: "MG",
  pix_key: "ana@x.com", pix_key_type: "email", picked: 2, hasSelfie: true, hasDoc: true, requiredOk: true };
const today = new Date("2026-12-10T12:00:00");

describe("worker sign-up", () => {
  it("passes every step when complete", () => { for (const s of [1, 2, 3, 4]) expect(signupProblem(s, ok, today)).toBeNull(); });
  it("asks for the essentials of step 1", () => {
    expect(signupProblem(1, { ...ok, full_name: "Ana" }, today)).toMatch(/sobrenome/);
    expect(signupProblem(1, { ...ok, phone: "1234" }, today)).toMatch(/Celular/);
    expect(signupProblem(1, { ...ok, birth_date: "2009-12-11" }, today)).toMatch(/18 anos/);
    expect(signupProblem(1, { ...ok, cpf: "111.111.111-11" }, today)).toMatch(/CPF/);
    expect(signupProblem(1, { ...ok, city: "" }, today)).toMatch(/cidade/);
  });
  it("counts age to the day", () => {
    expect(ageOn("2008-12-10", today)).toBe(18);
    expect(ageOn("2008-12-11", today)).toBe(17);
  });
  it("requires functions, selfie, document, Pix and terms", () => {
    expect(signupProblem(2, { ...ok, picked: 0 }, today)).toMatch(/função/);
    expect(signupProblem(3, { ...ok, hasSelfie: false }, today)).toMatch(/selfie/);
    expect(signupProblem(3, { ...ok, hasDoc: false }, today)).toMatch(/RG ou da CNH/);
    expect(signupProblem(4, { ...ok, pix_key: "" }, today)).toMatch(/Pix/);
    expect(signupProblem(4, { ...ok, requiredOk: false }, today)).toMatch(/obrigatórios/);
  });
  it("resumes old 7-step progress in the right place", () => {
    expect([1, 2, 3, 4, 5, 6, 7].map((s) => STEP_FROM_OLD[s])).toEqual([1, 1, 2, 2, 3, 3, 4]);
  });
});

import { describe, expect, it } from "vitest";
import { pullState } from "./pull-refresh";

describe("puxar para atualizar", () => {
  it("só atualiza depois de puxar o bastante", () => {
    expect(pullState(0).ready).toBe(false);
    expect(pullState(-30).offset).toBe(0);
    expect(pullState(60).ready).toBe(false);
    expect(pullState(130).ready).toBe(true);
  });
  it("a dica resiste e não passa do limite", () => {
    expect(pullState(1000).offset).toBe(120);
    expect(pullState(100).offset).toBe(50);
  });
});

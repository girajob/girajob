import { describe, expect, it } from "vitest";
import { extrasSplit } from "./job-extras";

describe("job extras (simple mode)", () => {
  it("o que está em uso aparece; o resto fica em Mais recursos", () => {
    const s = extrasSplit({ training: false, kit: true, register: false });
    expect(s.inUse.map((e) => e.key)).toEqual(["kit"]);
    expect(s.more.map((e) => e.key)).toEqual(["training", "register"]);
  });
  it("nada em uso: tudo dobrado", () => {
    expect(extrasSplit({ training: false, kit: false, register: false }).inUse).toEqual([]);
  });
});

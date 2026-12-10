import { describe, expect, it } from "vitest";
import { accountTypeFor, demoStep } from "./audience";

describe("public pages", () => {
  it("maps the choice to the account type", () => {
    expect(accountTypeFor("trabalhar")).toBe("professional");
    expect(accountTypeFor("contratar")).toBe("contractor");
  });
  it("steps the demo and holds the last state before looping", () => {
    expect([0, 1, 2, 3, 4, 5, 6].map((t) => demoStep(t, 4, 2))).toEqual([0, 1, 2, 3, 3, 3, 0]);
  });
});

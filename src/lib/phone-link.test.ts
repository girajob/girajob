import { describe, expect, it } from "vitest";
import { phoneLinks } from "./phone-link";

describe("phoneLinks", () => {
  it("formats and links", () => {
    expect(phoneLinks("31999998888")).toEqual({ text: "(31) 99999-8888", tel: "tel:+5531999998888", whatsapp: "https://wa.me/5531999998888" });
    expect(phoneLinks("+55 (31) 99999-8888")?.whatsapp).toBe("https://wa.me/5531999998888");
    expect(phoneLinks("123")).toBeNull();
    expect(phoneLinks(null)).toBeNull();
  });
});

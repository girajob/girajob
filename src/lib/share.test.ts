import { describe, expect, it } from "vitest";
import { inviteUrl, jobShareText, jobShareUrl, readRef, whatsappShare } from "./share";

describe("sharing", () => {
  it("reads only valid referral codes", () => {
    expect(readRef("?ref=abc234")).toBe("ABC234");
    expect(readRef("?x=1&ref=AB")).toBeNull();
    expect(readRef("")).toBeNull();
  });
  it("builds links and texts", () => {
    expect(jobShareUrl("https://g", "j1", "ABC234")).toBe("https://g/vaga/j1?ref=ABC234");
    expect(jobShareUrl("https://g", "j1")).toBe("https://g/vaga/j1");
    expect(inviteUrl("https://g", "ABC234")).toBe("https://g/?ref=ABC234");
    expect(jobShareText("Réveillon", "São Paulo", "31/12", "R$ 180,00")).toBe("Vaga na GiraJob: Réveillon, 31/12 em São Paulo, diária R$ 180,00. Dá uma olhada:");
    expect(whatsappShare("Oi", "https://g")).toBe("https://wa.me/?text=Oi%20https%3A%2F%2Fg");
  });
});

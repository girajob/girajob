import { describe, expect, it } from "vitest";
import { looksLikeEmail, teamInviteMessage, teamInviteUrl } from "./girajob-team";

describe("equipe GiraJob", () => {
  it("monta o link e a mensagem", () => {
    const url = teamInviteUrl("https://girajob.com.br", "abc");
    expect(url).toBe("https://girajob.com.br/convite-equipe/abc");
    expect(teamInviteMessage(url, "Gustavo Souza", "socio")).toMatch(/^Oi, Gustavo! .*Sócio \(só visualizar\).*abc$/);
  });
  it("confere o e-mail", () => {
    expect(looksLikeEmail(" a@b.com ")).toBe(true);
    expect(looksLikeEmail("a@b")).toBe(false);
  });
});

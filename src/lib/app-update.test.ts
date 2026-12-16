import { describe, expect, it } from "vitest";
import { entryScripts, hasNewVersion, versionTag } from "./app-update";

describe("versão nova do app", () => {
  it("lê os scripts de entrada e compara", () => {
    const a = entryScripts('<script type="module" src="/assets/index-AAA.js"></script><script src="https://x.com/y.js"></script>');
    const b = entryScripts('<script type="module" async src="https://girajob.com.br/assets/index-BBB.js"></script>');
    expect(a).toEqual(["/assets/index-AAA.js"]);
    expect(b).toEqual(["/assets/index-BBB.js"]);
    expect(hasNewVersion(a, b)).toBe(true);
    expect(hasNewVersion(a, a)).toBe(false);
    expect(hasNewVersion([], b)).toBe(false);
  });
});

describe("versionTag", () => {
  it("usa o nome do script principal", () => expect(versionTag(["/assets/index-Bx9kQ2aZ.js", "/assets/x-1.js"])).toBe("Bx9kQ2"));
  it("vazio sem script", () => expect(versionTag([])).toBe(""));
});

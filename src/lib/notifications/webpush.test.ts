// @vitest-environment node
import { describe, expect, it } from "vitest";
import { b64u, encryptPayload, isPushServiceUrl, unb64u, vapidAuthorization, vapidKeys } from "./webpush.server";

const enc = new TextEncoder();
const raw = (b: Uint8Array) => b as unknown as BufferSource;
async function hkdf(salt: Uint8Array, ikm: Uint8Array, info: Uint8Array, bytes: number) {
  const key = await crypto.subtle.importKey("raw", raw(ikm), "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt: raw(salt), info: raw(info) }, key, bytes * 8));
}
const cat = (...p: Uint8Array[]) => Uint8Array.from(p.flatMap((x) => [...x]));

describe("web push", () => {
  it("a mensagem cifrada é lida pelo aparelho inscrito (RFC 8291)", async () => {
    const device = (await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"])) as CryptoKeyPair;
    const uaPub = new Uint8Array((await crypto.subtle.exportKey("raw", device.publicKey)) as ArrayBuffer);
    const auth = crypto.getRandomValues(new Uint8Array(16));
    const message = await encryptPayload(b64u(uaPub), b64u(auth), enc.encode('{"title":"Contratação confirmada!"}'));

    const salt = message.slice(0, 16);
    expect(new DataView(message.buffer).getUint32(16)).toBe(4096);
    const asPub = message.slice(21, 21 + message[20]!);
    const asKey = await crypto.subtle.importKey("raw", raw(asPub), { name: "ECDH", namedCurve: "P-256" }, false, []);
    const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: asKey }, device.privateKey, 256));
    const ikm = await hkdf(auth, shared, cat(enc.encode("WebPush: info\0"), uaPub, asPub), 32);
    const cek = await hkdf(salt, ikm, enc.encode("Content-Encoding: aes128gcm\0"), 16);
    const nonce = await hkdf(salt, ikm, enc.encode("Content-Encoding: nonce\0"), 12);
    const key = await crypto.subtle.importKey("raw", raw(cek), "AES-GCM", false, ["decrypt"]);
    const plain = new Uint8Array(await crypto.subtle.decrypt({ name: "AES-GCM", iv: raw(nonce) }, key, raw(message.slice(21 + asPub.length))));
    expect(plain.at(-1)).toBe(2);
    expect(new TextDecoder().decode(plain.slice(0, -1))).toBe('{"title":"Contratação confirmada!"}');
  });

  it("a assinatura VAPID confere com a chave pública derivada do segredo", async () => {
    const keys = await vapidKeys("segredo-de-teste");
    expect((await vapidKeys("segredo-de-teste")).publicKey).toBe(keys.publicKey);
    expect(unb64u(keys.publicKey)).toHaveLength(65);
    const header = await vapidAuthorization(keys, "https://fcm.googleapis.com/fcm/send/abc", "https://girajob.example");
    const [, jwt, k] = /^vapid t=([^,]+), k=(.+)$/.exec(header)!;
    const [h, c, s] = jwt!.split(".");
    const pub = await crypto.subtle.importKey("raw", raw(unb64u(k!)), { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
    expect(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, pub, raw(unb64u(s!)), raw(enc.encode(`${h}.${c}`)))).toBe(true);
    expect(JSON.parse(new TextDecoder().decode(unb64u(c!)))).toMatchObject({ aud: "https://fcm.googleapis.com" });
  });

  it("só chama serviços de push conhecidos", () => {
    expect(isPushServiceUrl("https://fcm.googleapis.com/fcm/send/x")).toBe(true);
    expect(isPushServiceUrl("https://web.push.apple.com/x")).toBe(true);
    expect(isPushServiceUrl("https://updates.push.services.mozilla.com/x")).toBe(true);
    expect(isPushServiceUrl("https://evil.example/x")).toBe(false);
    expect(isPushServiceUrl("http://fcm.googleapis.com/x")).toBe(false);
  });
});

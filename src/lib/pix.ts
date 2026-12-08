// Pix "copia e cola": static BR Code (EMV MPM) built in the browser. No secrets involved.

/** CRC16/CCITT-FALSE (poly 0x1021, init 0xFFFF), 4 uppercase hex digits, as the BR Code requires. */
export function crc16(text: string): string {
  let crc = 0xffff;
  for (let i = 0; i < text.length; i++) {
    crc ^= text.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}

const tlv = (id: string, value: string) => `${id}${String(value.length).padStart(2, "0")}${value}`;

/** Banks reject accents and symbols in the name and city fields. */
function plain(text: string, max: number, fallback: string): string {
  const clean = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9 ]/g, " ").replace(/\s+/g, " ").trim().toUpperCase();
  return (clean || fallback).slice(0, max).trim();
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The key in the format the Pix directory stores: +55 phone, digits-only CPF/CNPJ, lowercase e-mail. */
export function normalizePixKey(key: string, type?: string | null): string {
  const raw = key.trim();
  const digits = raw.replace(/\D/g, "");
  const kind = type ?? (raw.includes("@") ? "email" : UUID.test(raw) ? "random" : raw.startsWith("+") ? "phone" : digits.length === 14 ? "cnpj" : digits.length === 11 ? "cpf" : "other");
  if (kind === "phone") {
    if ((digits.length === 12 || digits.length === 13) && digits.startsWith("55")) return `+${digits}`;
    return raw.startsWith("+") ? `+${digits}` : `+55${digits}`;
  }
  if (kind === "cpf" || kind === "cnpj") return digits;
  if (kind === "email" || kind === "random") return raw.toLowerCase();
  return raw;
}

export type PixCharge = { key: string; keyType?: string | null; name: string; city?: string | null; amount: number; txid?: string | null };

/** The code to paste in the bank app: key, receiver name, city, amount and the CRC at the end. */
export function pixCopyPaste({ key, keyType, name, city, amount, txid }: PixCharge): string {
  const account = tlv("00", "br.gov.bcb.pix") + tlv("01", normalizePixKey(key, keyType));
  const reference = (txid ?? "").replace(/[^A-Za-z0-9]/g, "").slice(0, 25) || "***";
  const body =
    tlv("00", "01") +
    tlv("26", account) +
    tlv("52", "0000") +
    tlv("53", "986") +
    (amount > 0 ? tlv("54", amount.toFixed(2)) : "") +
    tlv("58", "BR") +
    tlv("59", plain(name, 25, "RECEBEDOR")) +
    tlv("60", plain(city ?? "", 15, "BRASIL")) +
    tlv("62", tlv("05", reference)) +
    "6304";
  return body + crc16(body);
}

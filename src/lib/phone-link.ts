import { maskPhone } from "@/lib/masks";

/** Brazilian number from the profile: shown formatted, called with tel:, opened in WhatsApp with 55. */
export function phoneLinks(raw: string | null | undefined) {
  const d = (raw ?? "").replace(/\D/g, "");
  if (d.length < 10) return null;
  const local = d.length > 11 && d.startsWith("55") ? d.slice(2) : d;
  return { text: maskPhone(local), tel: `tel:+55${local}`, whatsapp: `https://wa.me/55${local}` };
}

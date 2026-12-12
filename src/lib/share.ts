/** Sharing jobs and inviting friends: links, texts and what is kept until the person signs in. */
const REF_KEY = "gj_ref";
const JOB_KEY = "gj_pending_job";
const store = {
  get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } },
  del: (k: string) => { try { localStorage.removeItem(k); } catch { /* ignore */ } },
};

/** A referral code looks like ABC234: 6 letters/digits, kept in upper case. */
export function readRef(search: string): string | null {
  const v = new URLSearchParams(search).get("ref")?.trim().toUpperCase() ?? "";
  return /^[A-Z0-9]{6}$/.test(v) ? v : null;
}
export const saveRef = (code: string) => store.set(REF_KEY, code);
export const pendingRef = () => store.get(REF_KEY);
export const clearRef = () => store.del(REF_KEY);
export const savePendingJob = (id: string) => store.set(JOB_KEY, id);
export const pendingJob = () => store.get(JOB_KEY);
export const clearPendingJob = () => store.del(JOB_KEY);
const CALL_KEY = "gj_pending_call";
/** A substitute-call link opened before signing in: honored by the worker home. */
export const savePendingCall = (token: string) => store.set(CALL_KEY, token);
export const pendingCall = () => store.get(CALL_KEY);
export const clearPendingCall = () => store.del(CALL_KEY);
export const callShareUrl = (origin: string, token: string) => `${origin}/chamado/${token}`;
export const callShareText = (role: string, title: string, city: string, arrive: string, pay: string) =>
  `URGENTE na GiraJob: ${role} para ${title} em ${city}, chegar até ${arrive}, diária ${pay}. Quem aceitar primeiro fica com a vaga:`;

export const jobShareUrl = (origin: string, jobId: string, code?: string | null) => `${origin}/vaga/${jobId}${code ? `?ref=${code}` : ""}`;
export const inviteUrl = (origin: string, code: string) => `${origin}/?ref=${code}`;

export function jobShareText(title: string, city: string, day: string, pay: string | null) {
  return `Vaga na GiraJob: ${title}, ${day} em ${city}${pay ? `, diária ${pay}` : ""}. Dá uma olhada:`;
}
export const INVITE_TEXT = "Tô usando a GiraJob para pegar trabalhos em eventos, bares e restaurantes, com pagamento combinado e tudo pelo celular. Entra pelo meu link:";

export const whatsappShare = (text: string, url: string) => `https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`;

/** The phone's own share sheet when there is one, otherwise WhatsApp. */
export async function shareLink(text: string, url: string, title = "GiraJob") {
  if (typeof navigator !== "undefined" && "share" in navigator) {
    try { await navigator.share({ title, text, url }); return "shared"; } catch (e) { if ((e as Error).name === "AbortError") return "cancelled"; }
  }
  window.open(whatsappShare(text, url), "_blank", "noopener");
  return "whatsapp";
}

// E-mail for the important notices (notifications.email): subject, HTML and plain text (tested). Sent by runtime.server.ts.

export const EMAIL_FROM_DEFAULT = "GiraJob <notificacoes@girajob.com.br>";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function emailContent(n: { title: string; body: string | null }, link: string, name?: string | null) {
  const first = name?.trim().split(/\s+/)[0];
  const hello = first ? `Olá, ${first}!` : "Olá!";
  const body = n.body ?? "";
  const text = `${hello}\n\n${n.title}\n\n${body}\n\nAbrir no GiraJob: ${link}\n\n—\nGiraJob · Oportunidades em movimento\nVocê recebe este e-mail por ter uma conta no GiraJob. Para não receber mais, desligue em Avisos no app.`;
  const html = `<!doctype html><html lang="pt-BR"><body style="margin:0;background:#fcf8f2;font-family:Arial,Helvetica,sans-serif;color:#170f2e">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#fcf8f2;padding:24px 0"><tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border-radius:16px;overflow:hidden">
<tr><td style="height:6px;background:linear-gradient(120deg,#5b12e0,#c2189f,#f07a2e,#f5b82e)"></td></tr>
<tr><td style="padding:28px 32px 8px"><span style="font-size:24px;font-weight:800;color:#5b12e0">Gira</span><span style="font-size:24px;font-weight:800;color:#f07a2e">Job</span></td></tr>
<tr><td style="padding:8px 32px 0;font-size:16px;color:#5e566e">${esc(hello)}</td></tr>
<tr><td style="padding:12px 32px 0;font-size:22px;font-weight:700;line-height:1.3">${esc(n.title)}</td></tr>
<tr><td style="padding:12px 32px 0;font-size:16px;line-height:1.5;color:#3b3450">${esc(body)}</td></tr>
<tr><td style="padding:24px 32px 28px"><a href="${esc(link)}" style="display:inline-block;background:#f07a2e;color:#170f2e;text-decoration:none;font-weight:700;font-size:16px;padding:12px 22px;border-radius:999px">Abrir no GiraJob</a></td></tr>
<tr><td style="padding:16px 32px 24px;border-top:1px solid #efe8dc;font-size:12px;line-height:1.5;color:#8a8298">GiraJob · Oportunidades em movimento<br>Você recebe este e-mail por ter uma conta no GiraJob. Para não receber mais, desligue em Avisos no app.</td></tr>
</table></td></tr></table></body></html>`;
  return { subject: n.title.slice(0, 150), html, text };
}

export const validEmail = (e: string | null | undefined) => !!e && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

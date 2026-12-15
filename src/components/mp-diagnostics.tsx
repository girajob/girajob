import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Button } from "@/components/ui/button";
import { errMsg } from "@/lib/format";
import { mpDiagnostics } from "@/lib/mercadopago.functions";

type Diag = Awaited<ReturnType<typeof mpDiagnostics>>;

/** Admin: shows whether the Pix runs in test or production and why (no secret is shown). */
export function MpDiagnostics() {
  const run = useServerFn(mpDiagnostics);
  const [d, setD] = useState<Diag | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function check() {
    setBusy(true); setErr(null);
    try { setD(await run()); } catch (e) { setErr(errMsg(e)); }
    setBusy(false);
  }
  const lines: [string, string, boolean][] = d ? [
    ["Modo do Pix", d.mode === "producao" ? "Produção (Pix real)" : "Teste", d.mode === "producao"],
    ["Segredo MERCADOPAGO_MODE", d.modeSet ? `encontrado, valor "${d.modeValue}"` : "não encontrado pelo servidor", d.mode === "producao"],
    ["Segredo MERCADOPAGO_ACCESS_TOKEN", d.tokenSet ? `encontrado (começa com ${d.tokenKind})` : "não encontrado", d.tokenSet],
    ["Conta do token", d.account ? (d.account.testUser ? "usuário de TESTE do Mercado Pago" : `conta real (${d.account.site ?? "?"})`) : d.accountError ?? "—", !!d.account && !d.account.testUser],
  ] : [];
  return (
    <section className="space-y-3 rounded-2xl border bg-card p-4 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-extrabold">Mercado Pago</h2>
          <p className="text-sm text-muted-foreground">Confere se o Pix está em teste ou produção. Nenhum token é mostrado.</p>
        </div>
        <Button variant="outline" onClick={() => void check()} disabled={busy}>{busy ? "Conferindo…" : "Conferir"}</Button>
      </div>
      {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
      {d && (
        <ul className="space-y-1.5 text-sm">
          {lines.map(([k, v, ok]) => <li key={k} className="flex flex-wrap justify-between gap-2"><span className="text-muted-foreground">{k}</span><strong className={ok ? "text-success" : "text-cta-ink"}>{v}</strong></li>)}
          {!!d.lookalikes.length && <li className="text-cta-ink">Segredos com nome parecido: {d.lookalikes.join(", ")}. O nome certo é MERCADOPAGO_MODE.</li>}
          {d.last && (
            <li className="mt-2 space-y-1 rounded-xl bg-muted p-3">
              <p className="font-semibold">Último Pix gerado ({new Date(d.last.at).toLocaleString("pt-BR")}) · R$ {d.last.amount.toFixed(2).replace(".", ",")} · {d.last.status}{d.last.mpStatus ? ` (${d.last.mpStatus})` : ""}</p>
              <p>Recebedor no código: <strong>{d.last.code.name ?? "não encontrado"}</strong>{d.last.code.city ? ` · ${d.last.code.city}` : ""}</p>
              <p>Ambiente: <strong className={d.last.sandbox ? "text-cta-ink" : "text-success"}>{d.last.sandbox ? "TESTE (sandbox)" : "real"}</strong>{d.last.ticketHost ? ` · ${d.last.ticketHost}` : ""}</p>
              {!d.last.code.valid && <p className="text-cta-ink">O código não tem o formato do Pix copia e cola.</p>}
              {d.last.error && <p className="text-destructive">Erro: {d.last.error}</p>}
            </li>
          )}
          {d.mode !== "producao" && <li className="text-muted-foreground">Para produção: crie o segredo MERCADOPAGO_MODE com o valor producao e faça Publish › Update.</li>}
        </ul>
      )}
    </section>
  );
}

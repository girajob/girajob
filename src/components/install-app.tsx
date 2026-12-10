import { useState } from "react";
import { Share, Smartphone, SquarePlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useInstall } from "@/lib/install";

const KEY = "gj-install-card-hidden";

/** Card on the worker and company homes: install GiraJob on the phone. Hidden once installed or closed. */
export function InstallAppCard({ audience }: { audience: "pro" | "company" }) {
  const { way, install } = useInstall();
  const [hidden, setHidden] = useState(() => { try { return localStorage.getItem(KEY) === "1"; } catch { return false; } });
  if (hidden || way === "installed" || way === "none") return null;
  const close = () => { setHidden(true); try { localStorage.setItem(KEY, "1"); } catch { /* private mode */ } };
  const why = audience === "pro" ? "Vagas, agenda e avisos na tela inicial, como um aplicativo." : "Vagas, check-in e portaria na tela inicial, como um aplicativo.";
  return (
    <section className="relative flex items-start gap-3 rounded-2xl border bg-card p-4 shadow-card">
      <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary-soft text-primary"><Smartphone className="size-5" /></span>
      <div className="min-w-0 flex-1 pr-6">
        <p className="font-bold">Instale o GiraJob no celular</p>
        <p className="text-sm text-muted-foreground">{why} Não ocupa espaço como os apps da loja.</p>
        {way === "android" && <Button size="sm" variant="cta" className="mt-2" onClick={() => void install()}>Instalar agora</Button>}
        {way === "ios" && (
          <p className="mt-2 text-sm">
            No Safari, toque em <Share className="inline size-4 align-text-bottom" aria-label="Compartilhar" /> e depois em
            <span className="font-semibold"> Adicionar à Tela de Início <SquarePlus className="inline size-4 align-text-bottom" aria-hidden="true" /></span>.
          </p>
        )}
      </div>
      <button type="button" onClick={close} aria-label="Fechar" className="absolute right-2 top-2 grid size-8 place-items-center rounded-lg hover:bg-muted"><X className="size-4" /></button>
    </section>
  );
}

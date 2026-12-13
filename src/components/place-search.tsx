import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { MapPin, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { findPlaces } from "@/lib/geocode.functions";
import type { PlaceHit } from "@/lib/geocode.server";

/** Type the place's name or the street ("Arena MRV", "Parque de Exposições Patos de Minas") and pick a suggestion. */
export function PlaceSearch({ onPick }: { onPick: (p: PlaceHit) => void }) {
  const search = useServerFn(findPlaces);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<PlaceHit[]>([]);
  const [state, setState] = useState<"idle" | "loading" | "none">("idle");
  const [open, setOpen] = useState(false);
  const seq = useRef(0);
  useEffect(() => {
    const text = q.trim();
    if (text.length < 3) { setHits([]); setState("idle"); return; }
    const id = ++seq.current;
    setState("loading");
    const t = setTimeout(async () => {
      try {
        const r = await search({ data: { q: text } });
        if (id !== seq.current) return;
        setHits(r); setState(r.length ? "idle" : "none"); setOpen(true);
      } catch { if (id === seq.current) { setHits([]); setState("none"); } }
    }, 400);
    return () => clearTimeout(t);
  }, [q, search]);
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
      <Input value={q} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 200)} className="pl-9" maxLength={120} autoComplete="off"
        placeholder="Ex.: Arena MRV, Parque de Exposições de Patos de Minas" aria-label="Buscar o local pelo nome ou endereço" />
      {open && q.trim().length >= 3 && (
        <div className="absolute inset-x-0 top-full z-30 mt-1 overflow-hidden rounded-xl border bg-popover shadow-lg">
          {state === "loading" && !hits.length && <p className="p-3 text-sm text-muted-foreground">Procurando…</p>}
          {state === "none" && <p className="p-3 text-sm text-muted-foreground">Nenhum local encontrado. Tente o nome com a cidade, ou preencha o CEP abaixo.</p>}
          {hits.length > 0 && (
            <ul role="listbox" aria-label="Locais encontrados">
              {hits.map((h, i) => (
                <li key={`${h.lat},${h.lng},${i}`}>
                  <button type="button" role="option" aria-selected={false} className="flex w-full items-start gap-2 px-3 py-2.5 text-left text-sm hover:bg-muted"
                    onMouseDown={(e) => e.preventDefault()} onClick={() => { onPick(h); setQ(""); setHits([]); setOpen(false); }}>
                    <MapPin className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
                    <span className="min-w-0">
                      <span className="block font-semibold">{h.name || h.address || h.city}</span>
                      <span className="block truncate text-xs text-muted-foreground">{[h.name ? h.address : "", `${h.city}/${h.state}`].filter(Boolean).join(" · ")}</span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

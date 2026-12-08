import { lazy, Suspense } from "react";
import { MapPin } from "lucide-react";
import { useMapToken } from "./use-map-token";
import type { Pos } from "@/lib/geo";
import { CHECKIN_RADII } from "@/lib/checkin";

const PinPicker = lazy(() => import("./pin-picker"));

export function LocationPicker({ value, onChange, radius, onRadius }: { value: Pos; onChange: (p: Pos) => void; radius: number; onRadius: (r: number) => void }) {
  const { token, ready } = useMapToken();
  return (
    <div className="space-y-2">
      <p className="flex items-center gap-1.5 text-sm font-semibold"><MapPin className="size-4 text-primary" /> Confira o ponto: é aí que o check-in vai acontecer</p>
      <div className="relative isolate z-0 overflow-hidden rounded-xl border bg-muted">
        {ready
          ? <Suspense fallback={<div className="h-56" />}><PinPicker token={token} value={value} onChange={onChange} radius={radius} /></Suspense>
          : <div className="h-56" />}
      </div>
      <div role="group" aria-label="Área do check-in" className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold">Área do check-in</span>
        {CHECKIN_RADII.map((r) => (
          <button key={r} type="button" aria-pressed={radius === r} onClick={() => onRadius(r)}
            className={radius === r ? "rounded-full bg-primary px-3 py-1 text-sm font-bold text-primary-foreground" : "rounded-full border bg-card px-3 py-1 text-sm font-semibold"}>
            {r} m
          </button>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">O profissional só consegue fazer o check-in pelo celular dentro do círculo.</p>
      <p className="text-xs text-muted-foreground">Se estiver errado, arraste o pino ou toque no lugar certo. Os profissionais só veem a região aproximada até serem contratados.</p>
    </div>
  );
}

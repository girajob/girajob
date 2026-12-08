import { lazy, Suspense } from "react";
import { MapPin } from "lucide-react";
import { useMapToken } from "./use-map-token";
import type { Pos } from "@/lib/geo";

const PinPicker = lazy(() => import("./pin-picker"));

export function LocationPicker({ value, onChange }: { value: Pos; onChange: (p: Pos) => void }) {
  const { token, ready } = useMapToken();
  return (
    <div className="space-y-2">
      <p className="flex items-center gap-1.5 text-sm font-semibold"><MapPin className="size-4 text-primary" /> Confira o ponto: é aí que o check-in vai acontecer</p>
      <div className="relative isolate z-0 overflow-hidden rounded-xl border bg-muted">
        {ready
          ? <Suspense fallback={<div className="h-56" />}><PinPicker token={token} value={value} onChange={onChange} /></Suspense>
          : <div className="h-56" />}
      </div>
      <p className="text-xs text-muted-foreground">Se estiver errado, arraste o pino ou toque no lugar certo. Os profissionais só veem a região aproximada até serem contratados.</p>
    </div>
  );
}

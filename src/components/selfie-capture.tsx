import { useEffect, useRef, useState } from "react";
import { Camera, ImageUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { readFaces, readPhoto, useCamera } from "@/lib/face";
import { faceProblem } from "@/lib/face-rules";

export type Selfie = { file: File; descriptor: number[] | null };

/** Selfie taken now with the front camera: waits for one clear face, then takes the picture by itself.
 *  Falls back to choosing a photo when there is no camera. */
export function SelfieCapture({ onTaken }: { onTaken: (s: Selfie) => void }) {
  const [mode, setMode] = useState<"camera" | "file">("camera");
  return mode === "camera"
    ? <CameraSelfie onTaken={onTaken} onNoCamera={() => setMode("file")} />
    : <FileSelfie onTaken={onTaken} />;
}

function CameraSelfie({ onTaken, onNoCamera }: { onTaken: (s: Selfie) => void; onNoCamera: () => void }) {
  const { video, state } = useCamera("user");
  const [hint, setHint] = useState("Abrindo a câmera…");
  const taken = useRef(onTaken);
  taken.current = onTaken;
  useEffect(() => { if (state === "erro") onNoCamera(); }, [state, onNoCamera]);
  useEffect(() => {
    if (state !== "pronta") return;
    let stop = false;
    let good = 0;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      if (stop || !video.current) return;
      try {
        const faces = await readFaces(video.current);
        if (stop) return;
        const problem = faceProblem(faces, { minShare: 0.25 });
        if (problem) { good = 0; setHint(problem); }
        else if (++good >= 2) {
          const v = video.current;
          const canvas = document.createElement("canvas");
          canvas.width = v.videoWidth; canvas.height = v.videoHeight;
          canvas.getContext("2d")!.drawImage(v, 0, 0);
          const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.88));
          if (blob) { stop = true; taken.current({ file: new File([blob], "selfie.jpg", { type: "image/jpeg" }), descriptor: faces[0]!.descriptor }); return; }
        } else setHint("Isso! Fique parado…");
      } catch {
        setHint("Não deu para usar a câmera aqui. Envie uma foto.");
        onNoCamera();
        return;
      }
      timer = setTimeout(() => void tick(), 350);
    };
    void tick();
    return () => { stop = true; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);
  return (
    <div className="space-y-2">
      <div className="relative mx-auto aspect-[3/4] w-full max-w-[260px] overflow-hidden rounded-3xl bg-black">
        <video ref={video} className="size-full -scale-x-100 object-cover" muted playsInline />
        <div aria-hidden="true" className="pointer-events-none absolute inset-[12%] rounded-[50%] border-4 border-white/80" />
      </div>
      <p role="status" className="text-center text-sm font-semibold">{hint}</p>
      <p className="text-center text-xs text-muted-foreground">A foto é tirada sozinha quando o rosto estiver bem enquadrado. Sem boné e sem óculos escuros.</p>
      <button type="button" onClick={onNoCamera} className="mx-auto block text-xs font-semibold text-primary underline">Prefiro enviar uma foto</button>
    </div>
  );
}

function FileSelfie({ onTaken }: { onTaken: (s: Selfie) => void }) {
  const [busy, setBusy] = useState(false);
  async function pick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setBusy(true);
    const url = URL.createObjectURL(file);
    const descriptor = await readPhoto(url).catch(() => null);
    URL.revokeObjectURL(url);
    setBusy(false);
    onTaken({ file, descriptor });
  }
  return (
    <div className="flex flex-col items-center gap-2">
      <Button asChild variant="outline" disabled={busy}>
        <label className="cursor-pointer"><ImageUp /> {busy ? "Lendo a foto…" : "Enviar foto do rosto"}
          <input type="file" accept="image/*" capture="user" className="hidden" onChange={(e) => void pick(e)} /></label>
      </Button>
      <p className="flex items-center gap-1 text-xs text-muted-foreground"><Camera className="size-3.5" /> Rosto de frente, bem iluminado, só você na foto.</p>
    </div>
  );
}

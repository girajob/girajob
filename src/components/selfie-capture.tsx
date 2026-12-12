import { useEffect, useRef, useState } from "react";
import { Camera, ImageUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { findFaces, loadFaceApi, readFaces, readPhoto, useCamera } from "@/lib/face";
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

/** Signature of the picture taken, waiting at most `ms` for the full reader (null = could not read: the admin compares by eye). */
async function signatureOf(canvas: HTMLCanvasElement, ms: number) {
  const read = readFaces(canvas).then((f) => (f.length === 1 ? f[0]!.descriptor : null)).catch(() => null);
  return Promise.race([read, new Promise<null>((r) => setTimeout(() => r(null), ms))]);
}

function CameraSelfie({ onTaken, onNoCamera }: { onTaken: (s: Selfie) => void; onNoCamera: () => void }) {
  const { video, state } = useCamera("user");
  const [hint, setHint] = useState("Abrindo a câmera…");
  const [manual, setManual] = useState(false);
  const [saving, setSaving] = useState(false);
  const taken = useRef(onTaken);
  taken.current = onTaken;
  const done = useRef(false);
  useEffect(() => { if (state === "erro") onNoCamera(); }, [state, onNoCamera]);
  // The heavy reader (≈7 MB) starts downloading as soon as the screen opens, in parallel with the camera.
  useEffect(() => { void loadFaceApi().catch(() => {}); }, []);

  async function shoot() {
    const v = video.current;
    if (done.current || !v || !v.videoWidth) return;
    done.current = true;
    setSaving(true);
    setHint("Foto tirada! Conferindo o rosto…");
    const canvas = document.createElement("canvas");
    canvas.width = v.videoWidth; canvas.height = v.videoHeight;
    canvas.getContext("2d")!.drawImage(v, 0, 0);
    const [blob, descriptor] = await Promise.all([
      new Promise<Blob | null>((r) => canvas.toBlob(r, "image/jpeg", 0.88)),
      signatureOf(canvas, 12_000),
    ]);
    if (!blob) { done.current = false; setSaving(false); setHint("Não deu para salvar a foto, tente de novo"); return; }
    taken.current({ file: new File([blob], "selfie.jpg", { type: "image/jpeg" }), descriptor });
  }

  useEffect(() => {
    if (state !== "pronta") return;
    let stop = false;
    let good = 0;
    let timer: ReturnType<typeof setTimeout>;
    setHint("Preparando a leitura do rosto…");
    // If the framing guide takes long (slow phone or connection), the person can take the photo by hand.
    const manualTimer = setTimeout(() => setManual(true), 5000);
    const tick = async () => {
      if (stop || done.current || !video.current) return;
      try {
        const faces = await findFaces(video.current);
        if (stop || done.current) return;
        const problem = faceProblem(faces, { minShare: 0.25, framingOnly: true });
        if (problem) { good = 0; setHint(problem); }
        else if (++good >= 2) { void shoot(); return; }
        else setHint("Isso! Fique parado…");
      } catch {
        setManual(true);
        setHint("Enquadre o rosto no círculo e toque em Tirar foto.");
        return;
      }
      timer = setTimeout(() => void tick(), 250);
    };
    void tick();
    return () => { stop = true; clearTimeout(timer); clearTimeout(manualTimer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);
  return (
    <div className="space-y-2">
      <div className="relative mx-auto aspect-[3/4] w-full max-w-[260px] overflow-hidden rounded-3xl bg-black">
        <video ref={video} className="size-full -scale-x-100 object-cover" muted playsInline />
        <div aria-hidden="true" className="pointer-events-none absolute inset-[12%] rounded-[50%] border-4 border-white/80" />
      </div>
      <p role="status" className="text-center text-sm font-semibold">{hint}</p>
      {manual && state === "pronta" && !saving && <Button type="button" className="mx-auto flex" onClick={() => void shoot()}><Camera /> Tirar foto</Button>}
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
    const descriptor = await Promise.race([readPhoto(url).catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), 12_000))]);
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

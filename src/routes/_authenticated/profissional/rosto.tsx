import { createFileRoute, Link } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, ScanFace, ShieldCheck, Trash2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { PageHeader, Spinner } from "@/components/gj";
import { errMsg, fmtDate } from "@/lib/format";
import { useMe } from "@/lib/session";
import { useMediaUrl } from "@/lib/media";
import { faceReaderReady, findFaces, loadFaceApi, readFaces, readPhoto, useCamera } from "@/lib/face";
import { SAME_AS_PHOTO, averageFace, faceDistance, faceProblem, readsAgree } from "@/lib/face-rules";

export const Route = createFileRoute("/_authenticated/profissional/rosto")({
  head: () => ({ meta: [{ title: "Entrada pelo rosto — GiraJob" }] }),
  component: FacePage,
});

function FacePage() {
  const qc = useQueryClient();
  const [camera, setCamera] = useState(false);
  const [consent, setConsent] = useState(false);
  // Start loading the reader as soon as the page opens, so the camera is quick when the person taps.
  useEffect(() => { const t = setTimeout(() => void loadFaceApi().catch(() => undefined), 300); return () => clearTimeout(t); }, []);
  const status = useQuery({
    queryKey: ["my-face"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_face_status");
      if (error) throw error;
      return data?.[0] ?? null;
    },
  });
  async function remove() {
    const { error } = await supabase.rpc("delete_my_face");
    if (error) { toast.error(errMsg(error)); return; }
    toast.success("Rosto apagado. Na portaria use o QR ou o código.");
    void qc.invalidateQueries({ queryKey: ["my-face"] });
  }
  if (status.isLoading) return <Spinner />;
  const on = !!status.data?.registered;

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <Link to="/profissional/perfil" className="inline-flex items-center gap-1 text-sm font-semibold text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" /> Perfil</Link>
      <PageHeader title="Entrada pelo rosto" />
      <section className="rounded-2xl border bg-card p-5 shadow-card">
        <div className="flex items-start gap-3">
          <span className="grid size-12 shrink-0 place-items-center rounded-2xl bg-primary-soft text-primary"><ScanFace className="size-6" /></span>
          <div>
            <p className="font-bold">{on ? "Seu rosto está cadastrado" : "Chegue e entre, sem celular na mão"}</p>
            <p className="text-sm text-muted-foreground">
              {on ? `Cadastrado em ${fmtDate(status.data!.updated_at!)}. Nos eventos com entrada pelo rosto, a portaria aponta a câmera e a sua entrada aparece na hora.`
                : "Nos eventos com entrada pelo rosto, a portaria aponta a câmera para você e confirma. QR e código continuam valendo."}
            </p>
          </div>
        </div>
        {on && (
          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => { setConsent(true); setCamera(true); }}>Cadastrar de novo</Button>
            <Button variant="ghost" className="text-destructive" onClick={() => void remove()}><Trash2 /> Apagar meu rosto</Button>
          </div>
        )}
      </section>

      {!on && !camera && (
        <section className="space-y-3 rounded-2xl border bg-card p-5 shadow-card">
          <h2 className="flex items-center gap-2 font-bold"><ShieldCheck className="size-5 text-success" /> Como usamos o seu rosto</h2>
          <ul className="list-disc space-y-1 pl-5 text-sm">
            <li>Guardamos só uma assinatura em números do seu rosto. A foto tirada agora não é guardada.</li>
            <li>Ela serve só para liberar a sua entrada nos eventos em que você foi contratado.</li>
            <li>A portaria só compara com a equipe daquele evento e vê a foto do seu cadastro, nunca os números.</li>
            <li>Você pode apagar quando quiser, aqui mesmo. Não é obrigatório.</li>
          </ul>
          <label className="flex cursor-pointer items-start gap-3 rounded-xl border-2 p-3 text-sm">
            <input type="checkbox" className="mt-0.5 size-5 accent-[#5b12e0]" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            <span>Autorizo a GiraJob a usar o meu rosto (dado biométrico) só para liberar a minha entrada nos eventos, como explicado acima.</span>
          </label>
          <Button variant="cta" className="h-12 w-full" disabled={!consent} onClick={() => setCamera(true)}><ScanFace /> Abrir a câmera</Button>
        </section>
      )}

      {camera && consent && (
        <Enroll onDone={() => { setCamera(false); void qc.invalidateQueries({ queryKey: ["my-face"] }); }} onCancel={() => setCamera(false)} />
      )}
    </div>
  );
}

function Enroll({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const { data: me } = useMe();
  const photo = useMediaUrl(me?.profile?.avatar_url);
  const { video, state } = useCamera("user");
  const [hint, setHint] = useState("Posicione o rosto dentro do círculo");
  const [progress, setProgress] = useState(0);
  const [saving, setSaving] = useState(false);
  const [round, setRound] = useState(0);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);

  useEffect(() => {
    if (state !== "pronta") return;
    let stop = false;
    const reads: number[][] = [];
    setProgress(0);
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      if (stop || !video.current) return;
      try {
        // While the full reader is still loading (first time only), the small detector already guides the framing.
        if (!faceReaderReady()) {
          void loadFaceApi().catch(() => undefined);
          const found = await findFaces(video.current);
          if (stop) return;
          setHint(faceProblem(found, { minShare: 0.25 }) ?? "Isso! Preparando o leitor (só na primeira vez)…");
          timer = setTimeout(() => void tick(), 250);
          return;
        }
        const faces = await readFaces(video.current);
        if (stop) return;
        const problem = faceProblem(faces, { minShare: 0.25 });
        if (problem) setHint(problem);
        else {
          reads.push(faces[0]!.descriptor);
          setProgress(reads.length);
          setHint("Isso! Fique parado…");
          if (reads.length >= 5) { void finish(reads); return; }
        }
      } catch {
        setHint("Não foi possível carregar o leitor. Confira a internet e tente de novo.");
        return;
      }
      timer = setTimeout(() => void tick(), 120);
    };
    timer = setTimeout(() => void tick(), round ? 1200 : 0);
    return () => { stop = true; clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, round]);

  async function finish(list: number[][]) {
    if (!alive.current) return;
    if (!readsAgree(list)) { retry("Você se mexeu muito. Vamos de novo, olhando para a câmera."); return; }
    const face = averageFace(list);
    setSaving(true);
    if (photo) {
      try {
        const ref = await readPhoto(photo);
        if (!alive.current) return;
        if (ref && faceDistance(ref, face) > SAME_AS_PHOTO) {
          setSaving(false);
          retry("O rosto não parece com a foto do seu cadastro. Se mudou de visual, atualize a foto em Editar cadastro.");
          return;
        }
      } catch { /* photo unreadable: the gate still sees the photo and confirms */ }
    }
    if (!alive.current) return;
    const { error } = await supabase.rpc("set_my_face", { _descriptor: face, _consent: true });
    setSaving(false);
    if (error) { retry(errMsg(error)); return; }
    toast.success("Rosto cadastrado! Na portaria é só olhar para a câmera.");
    onDone();
  }
  function retry(msg: string) {
    toast.error(msg);
    setHint("Posicione o rosto dentro do círculo");
    setRound((r) => r + 1);
  }

  return (
    <section className="space-y-3 rounded-2xl border bg-card p-4 shadow-card">
      {state === "erro" ? (
        <p role="alert" className="text-sm text-destructive">Não foi possível abrir a câmera. Permita o uso da câmera no navegador e tente de novo.</p>
      ) : (
        <div className="relative mx-auto aspect-[3/4] w-full max-w-xs overflow-hidden rounded-3xl bg-black">
          <video ref={video} className="size-full -scale-x-100 object-cover" muted playsInline />
          <div aria-hidden="true" className="pointer-events-none absolute inset-[12%] rounded-[50%] border-4 border-white/80" />
          {saving && <div className="absolute inset-0 grid place-items-center bg-black/50"><Spinner /></div>}
        </div>
      )}
      <p role="status" className="text-center font-semibold">{saving ? "Conferindo…" : state === "abrindo" ? "Abrindo a câmera…" : hint}</p>
      <div className="flex justify-center gap-1.5" aria-hidden="true">
        {[0, 1, 2, 3, 4].map((i) => <span key={i} className={`size-2.5 rounded-full ${i < progress ? "bg-success" : "bg-muted"}`} />)}
      </div>
      <p className="text-center text-xs text-muted-foreground">Tire óculos escuros e boné. Luz de frente ajuda.</p>
      <Button variant="outline" className="h-11 w-full" onClick={() => { alive.current = false; onCancel(); }}>Cancelar</Button>
    </section>
  );
}

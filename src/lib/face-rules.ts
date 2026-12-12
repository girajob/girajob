// Pure rules for reading a face (no camera, no model): tested in face-rules.test.ts.

export const FACE_SIZE = 128;
/** Same person as the registration photo when under this distance (enrollment check). */
export const SAME_AS_PHOTO = 0.6;

export type FaceRead = { score: number; box: { width: number; height: number }; frameWidth: number; descriptor: number[] };

export function faceDistance(a: number[], b: number[]) {
  if (a.length !== b.length) return Infinity;
  let s = 0;
  for (let i = 0; i < a.length; i++) s += (a[i]! - b[i]!) ** 2;
  return Math.sqrt(s);
}

export function averageFace(list: number[][]) {
  if (!list.length) return [];
  const out = new Array<number>(list[0]!.length).fill(0);
  for (const d of list) d.forEach((v, i) => { out[i]! += v / list.length; });
  return out;
}

/** What to tell the person in front of the camera, or null when the read is good enough. */
export function faceProblem(faces: FaceRead[], opts: { minShare?: number; framingOnly?: boolean } = {}): string | null {
  if (faces.length === 0) return "Posicione o rosto dentro do círculo";
  if (faces.length > 1) return "Só uma pessoa por vez na câmera";
  const f = faces[0]!;
  if (f.score < 0.6) return "Rosto pouco nítido: melhore a luz";
  if (f.box.width / f.frameWidth < (opts.minShare ?? 0.2)) return "Aproxime um pouco o rosto";
  if (!opts.framingOnly && f.descriptor.length !== FACE_SIZE) return "Não deu para ler o rosto, tente de novo";
  return null;
}

/** Several good reads of the same person should agree; a big spread means movement or two people. */
export function readsAgree(list: number[][], max = 0.45) {
  const avg = averageFace(list);
  return list.every((d) => faceDistance(d, avg) < max);
}

/** Admin hint from the browser's selfie × ID comparison (distance null = could not compare). */
export function identityVerdict(distance: number | null | undefined): { tone: "ok" | "warn" | "bad" | "muted"; text: string } {
  if (distance === undefined) return { tone: "muted", text: "Cadastro antigo: sem comparação automática" };
  if (distance === null) return { tone: "muted", text: "Não deu para comparar a selfie com o documento: confira a olho" };
  if (distance < 0.5) return { tone: "ok", text: "Selfie confere com a foto do documento" };
  if (distance <= SAME_AS_PHOTO) return { tone: "warn", text: "Selfie parecida com o documento: confira com atenção" };
  return { tone: "bad", text: "Selfie não parece com a foto do documento" };
}

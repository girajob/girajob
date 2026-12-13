/** Training materials (0138): file limits, storage path and the status shown to the company. */
export type TrainingKind = "pdf" | "video" | "link";
export const PDF_MAX = 20 * 1024 * 1024;
export const VIDEO_MAX = 50 * 1024 * 1024;
const VIDEO_TYPES = ["video/mp4", "video/webm", "video/quicktime"];

export function trainingFileProblem(kind: TrainingKind, f: { size: number; type: string }): string | null {
  if (kind === "pdf") {
    if (f.type !== "application/pdf") return "Envie um arquivo PDF";
    if (f.size > PDF_MAX) return "O PDF pode ter até 20 MB";
  }
  if (kind === "video") {
    if (!VIDEO_TYPES.includes(f.type)) return "Envie um vídeo MP4, WEBM ou MOV";
    if (f.size > VIDEO_MAX) return "O vídeo pode ter até 50 MB. Vídeo maior: use um link do YouTube (não listado) ou do Google Drive";
  }
  return null;
}

export function trainingLinkProblem(url: string): string | null {
  return /^https:\/\/\S+\.\S+/.test(url.trim()) ? null : "Cole um link que comece com https://";
}

/** Storage path under the uploader's own folder, as the database expects. */
export function trainingFilePath(userId: string, materialId: string, name: string, now = Date.now()) {
  const ext = (name.split(".").pop() ?? "bin").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "bin";
  return `${userId}/treinamentos/${materialId}/${now}.${ext}`;
}

export type PersonTraining = { total: number; opened: number; acknowledged: number; open_questions: number };
/** One line per person for the company and the gate. */
export function trainingStatus(p: PersonTraining): { text: string; tone: "ok" | "wait" | "alert" | "off" } {
  if (p.open_questions > 0) return { text: p.open_questions === 1 ? "Tem 1 dúvida" : `Tem ${p.open_questions} dúvidas`, tone: "alert" };
  if (p.acknowledged >= p.total) return { text: "Ciente ✓", tone: "ok" };
  if (p.opened > 0) return { text: `Abriu, falta o ciente (${p.acknowledged}/${p.total})`, tone: "wait" };
  return { text: "Ainda não abriu", tone: "off" };
}

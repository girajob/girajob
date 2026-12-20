import { ownDomainFileUrl } from "@/lib/file-link";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

export const PAYMENT_FILE_MAX = 5 * 1024 * 1024;
const OK_TYPES = ["image/jpeg", "image/png", "image/webp", "image/heic", "application/pdf"];

/** Message for a file that can't be attached, or null when it is fine (pure, tested). */
export function paymentFileProblem(f: { size: number; type: string }): string | null {
  if (!OK_TYPES.includes(f.type)) return "Envie uma foto (JPG, PNG) ou um PDF";
  if (f.size > PAYMENT_FILE_MAX) return "O arquivo pode ter até 5 MB";
  return null;
}

/** Storage path under the uploader's own folder, as the database expects. */
export function paymentFilePath(userId: string, paymentId: string, name: string, now = Date.now()): string {
  const ext = (name.split(".").pop() ?? "bin").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "bin";
  return `${userId}/pagamentos/${paymentId}/${now}.${ext}`;
}

/** Uploads to the private 'documents' bucket and returns the path to send with the message. */
export async function uploadPaymentFile(paymentId: string, file: File): Promise<string> {
  const problem = paymentFileProblem(file);
  if (problem) throw new Error(problem);
  const { data: u } = await supabase.auth.getUser();
  if (!u.user) throw new Error("Entre na sua conta de novo");
  const path = paymentFilePath(u.user.id, paymentId, file.name);
  const { error } = await supabase.storage.from("documents").upload(path, file, { contentType: file.type, upsert: false });
  if (error) throw error;
  return path;
}

/** Short-lived link to an attachment the person may read (checked by the bucket's rules). */
export function usePaymentFileUrl(path: string | null) {
  return useQuery({
    queryKey: ["payment-file", path],
    enabled: !!path,
    staleTime: 4 * 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.storage.from("documents").createSignedUrl(path!, 300);
      if (error) throw error;
      return ownDomainFileUrl(data.signedUrl);
    },
  }).data;
}

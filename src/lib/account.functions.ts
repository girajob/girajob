import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export type DeleteAccountResult = { ok: true } | { ok: false; message: string };

/**
 * "Excluir minha conta" (App Store / Google Play): the database erases the personal data (delete_my_account, which
 * refuses while there is upcoming work, open fees, an own company, a seller balance or staff access), then the server
 * removes the identity files and the login (soft delete: frees the e-mail and the Google login, keeps the history rows).
 */
export const deleteMyAccount = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => z.object({ reason: z.string().max(500).optional(), reasonCode: z.string().max(40).optional() }).parse(d))
  .handler(async ({ data, context }): Promise<DeleteAccountResult> => {
    const res = await context.supabase.rpc("delete_my_account", { _reason: data.reason ?? "", ...(data.reasonCode ? { _reason_code: data.reasonCode } : {}) });
    if (res.error) return { ok: false, message: res.error.message };
    const uid = context.userId;
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");

    // identity files: ID documents and selfies (payment/support attachments stay with the conversation they belong to)
    for (const [bucket, prefixes] of [["documents", ["documento-"]], ["media", ["avatar-"]]] as const) {
      const { data: files } = await supabaseAdmin.storage.from(bucket).list(uid, { limit: 100 });
      const paths = (files ?? []).filter((f) => prefixes.some((p) => f.name.startsWith(p))).map((f) => `${uid}/${f.name}`);
      if (paths.length) await supabaseAdmin.storage.from(bucket).remove(paths);
    }

    const del = await supabaseAdmin.auth.admin.deleteUser(uid, true);
    if (del.error) return { ok: false, message: "Seus dados foram apagados, mas não conseguimos encerrar o login agora. Tente de novo em instantes." };
    await supabaseAdmin.rpc("account_deletion_done", { _user: uid });
    return { ok: true };
  });

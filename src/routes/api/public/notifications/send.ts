import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";

// Called by the database right after a notice is created. The caller is not trusted:
// the body only names a notice, the notice is taken once (dispatched_at) and nothing is returned.
const Body = z.object({ id: z.string().uuid() });

export const Route = createFileRoute("/api/public/notifications/send")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const parsed = Body.safeParse(await request.json().catch(() => null));
        if (!parsed.success) return new Response("Invalid request", { status: 400 });
        try {
          const { sendNotification } = await import("@/lib/notifications/runtime.server");
          await sendNotification(parsed.data.id, new URL(request.url).origin);
          return Response.json({ ok: true });
        } catch (e) {
          console.error("send-notification failed", e);
          return new Response("Error", { status: 500 });
        }
      },
    },
  },
});

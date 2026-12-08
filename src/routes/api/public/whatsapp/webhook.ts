import { createFileRoute } from "@tanstack/react-router";
import { verifyWebhookRequest } from "@lovable.dev/webhooks-js";
import type { Json } from "@/integrations/supabase/types";

// Delivery receipts and account notices from WhatsApp. Every verified delivery is stored
// before it is processed; receipts that arrive before the message id is saved stay pending.
export const Route = createFileRoute("/api/public/whatsapp/webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const secret = process.env["WHATSAPP_API_KEY"];
        if (!secret) return new Response("Not configured", { status: 401 });
        const deliveryId = request.headers.get("x-lovable-delivery");
        const event = request.headers.get("x-lovable-event");
        let payload: Json = null;
        try {
          payload = (await verifyWebhookRequest<Json>({ req: request, secret, maxBodyBytes: 4 * 1024 * 1024 })).payload;
        } catch {
          return new Response("Invalid signature", { status: 401 });
        }
        if (!deliveryId || !event || payload === null) return new Response("Missing delivery headers", { status: 400 });
        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const { error } = await supabaseAdmin.from("whatsapp_webhook_events")
          .upsert({ delivery_id: deliveryId, event, payload }, { onConflict: "delivery_id", ignoreDuplicates: true });
        if (error) {
          console.error("whatsapp webhook not stored", error.message);
          return new Response("Storage error", { status: 500 });
        }
        const processed = await supabaseAdmin.rpc("process_whatsapp_events", { _limit: 20 });
        if (processed.error) {
          console.error("whatsapp webhook not processed", processed.error.message);
          return new Response("Processing error", { status: 500 });
        }
        return new Response("ok");
      },
    },
  },
});

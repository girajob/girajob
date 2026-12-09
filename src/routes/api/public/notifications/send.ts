import { createFileRoute } from "@tanstack/react-router";
import { handleDeliveryRequest } from "@/lib/notifications/delivery-request";

export const Route = createFileRoute("/api/public/notifications/send")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        try {
          return await handleDeliveryRequest(request, async (id, token) => {
            const { sendNotification } = await import("@/lib/notifications/runtime.server");
            return sendNotification(id, token);
          });
        } catch (e) {
          console.error("send-notification failed", e);
          return new Response("Error", { status: 500 });
        }
      },
    },
  },
});

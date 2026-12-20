import { createFileRoute } from "@tanstack/react-router";
import { signatureManifest, signatureParts } from "@/lib/mercadopago";

// Mercado Pago notifications (topic "order"). The signature (MERCADOPAGO_WEBHOOK_SECRET) is mandatory.
// Even so nothing in the notice is trusted: the order is read back from Mercado Pago with GiraJob's token.
export const Route = createFileRoute("/api/public/mercadopago/webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const url = new URL(request.url);
        let body: { type?: string; data?: { id?: string } } = {};
        try { body = (await request.json()) as typeof body; } catch { /* empty or not JSON */ }
        const dataId = url.searchParams.get("data.id") ?? body.data?.id ?? "";
        if (!dataId || !/^[A-Za-z0-9_-]{1,64}$/.test(dataId)) return new Response("ignored", { status: 200 });
        const secret = process.env["MERCADOPAGO_WEBHOOK_SECRET"];
        // Without the secret nobody can prove the notice came from Mercado Pago: refuse (the Pix screen still polls).
        if (!secret) {
          console.error("mercadopago webhook: MERCADOPAGO_WEBHOOK_SECRET is not set");
          return new Response("Webhook not configured", { status: 503 });
        }
        {
          const { ts, v1 } = signatureParts(request.headers.get("x-signature"));
          if (!ts || !v1) return new Response("Invalid signature", { status: 401 });
          const { createHmac, timingSafeEqual } = await import("node:crypto");
          const expected = createHmac("sha256", secret).update(signatureManifest(dataId, request.headers.get("x-request-id"), ts)).digest("hex");
          const a = Buffer.from(expected), b = Buffer.from(v1);
          if (a.length !== b.length || !timingSafeEqual(a, b)) return new Response("Invalid signature", { status: 401 });
        }
        const type = url.searchParams.get("type") ?? body.type ?? "";
        if (type && type !== "order") return new Response("ignored", { status: 200 });
        try {
          const { syncOrder } = await import("@/lib/mercadopago.functions");
          await syncOrder(dataId);
        } catch (e) {
          console.error("mercadopago webhook", e instanceof Error ? e.message : e);
          return new Response("retry", { status: 500 });
        }
        return new Response("ok");
      },
    },
  },
});

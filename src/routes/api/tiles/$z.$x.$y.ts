import { createFileRoute } from "@tanstack/react-router";

// Map images for signed-in users. The MapTiler key stays on the server; the caller proves itself with
// the short-lived token from getMapSession, because <img> requests cannot carry the sign-in header.
export const Route = createFileRoute("/api/tiles/$z/$x/$y")({
  server: {
    handlers: {
      GET: async ({ request, params }) => {
        const key = process.env["MAPTILER_API_KEY"];
        const secret = process.env["TILE_TOKEN_SECRET"];
        if (!key || !secret) return new Response("Map unavailable", { status: 503 });
        const z = Number(params.z), x = Number(params.x), y = Number(params.y);
        const ok = [z, x, y].every(Number.isInteger) && z >= 0 && z <= 18 && x >= 0 && y >= 0 && x < 2 ** z && y < 2 ** z;
        if (!ok) return new Response("Invalid tile", { status: 400 });
        const { verifyTileToken } = await import("@/lib/geocode.server");
        if (!(await verifyTileToken(new URL(request.url).searchParams.get("t"), secret))) {
          return new Response("Unauthorized", { status: 401 });
        }
        const res = await fetch(`https://api.maptiler.com/maps/streets-v2/256/${z}/${x}/${y}.png?key=${encodeURIComponent(key)}`);
        if (!res.ok) return new Response("Tile unavailable", { status: 502 });
        return new Response(res.body, {
          headers: { "content-type": res.headers.get("content-type") ?? "image/png", "cache-control": "private, max-age=86400" },
        });
      },
    },
  },
});

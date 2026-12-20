import { createFileRoute } from "@tanstack/react-router";
import { isStorageSignedPath } from "@/lib/file-link";

// Opens a private file (training PDF or video, receipts) under girajob.com.br instead of the storage host, so the
// address bar never shows the infrastructure provider. The signed token in `u` is the permission: without a valid,
// unexpired token storage refuses, and only signed-object paths of our own storage are ever fetched (no open proxy).
export const Route = createFileRoute("/api/public/arquivo")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const u = new URL(request.url).searchParams.get("u") ?? "";
        const base = process.env["SUPABASE_URL"];
        if (!base || !isStorageSignedPath(u)) return new Response("Arquivo inválido", { status: 400 });
        const range = request.headers.get("range");
        const upstream = await fetch(new URL(u, base), { headers: range ? { range } : {} });
        if (!upstream.ok && upstream.status !== 206) return new Response("Arquivo não encontrado ou link vencido", { status: upstream.status === 400 ? 404 : upstream.status });
        const headers = new Headers();
        for (const h of ["content-type", "content-length", "content-range", "accept-ranges", "last-modified", "etag"]) {
          const v = upstream.headers.get(h);
          if (v) headers.set(h, v);
        }
        const name = decodeURIComponent(u.split("?")[0]!.split("/").pop() ?? "arquivo").replace(/[^\w.\- ]/g, "_");
        headers.set("content-disposition", `inline; filename="${name}"`);
        headers.set("cache-control", "private, max-age=600");
        headers.set("x-content-type-options", "nosniff");
        return new Response(upstream.body, { status: upstream.status, headers });
      },
    },
  },
});

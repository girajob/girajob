import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { geocode, makeTileToken } from "./geocode.server";

const Address = z.object({
  cep: z.string().max(12).optional(),
  address: z.string().max(200).optional(),
  city: z.string().min(1).max(80),
  state: z.string().min(2).max(2),
});

/** Finds an address on the map. Never throws for a missing key or a failed search: the job is saved anyway. */
export const geocodeAddress = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d) => Address.parse(d))
  .handler(async ({ data }) => geocode(data, process.env["MAPTILER_API_KEY"]));

/** Token for the map images; null when the map provider is not configured. */
export const getMapSession = createServerFn({ method: "GET" })
  .middleware([requireSupabaseAuth])
  .handler(async () => {
    const secret = process.env["TILE_TOKEN_SECRET"];
    if (!process.env["MAPTILER_API_KEY"] || !secret) return { token: null as string | null };
    return { token: (await makeTileToken(secret)) as string | null };
  });

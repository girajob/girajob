import { queryOptions } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { SellerProfile } from "@/lib/seller";

/** The seller's own data; null for an admin who is not a seller. */
export const sellerProfileQuery = queryOptions({
  queryKey: ["seller-profile"],
  queryFn: async () => {
    const { data, error } = await supabase.rpc("my_seller_profile");
    if (error) throw error;
    return data as unknown as SellerProfile | null;
  },
});

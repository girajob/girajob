import { supabase } from "@/integrations/supabase/client";

/**
 * Signed-in user read from the session kept on the phone (no trip to the server), refreshed by the Supabase client when
 * the token expires. supabase.auth.getUser() asks the server every time and made each opening wait. Permissions stay
 * enforced by the database (RLS and functions check the token on every call), so this only decides which screen to show.
 */
export async function getUserFast() {
  const { data } = await supabase.auth.getSession();
  return { data: { user: data.session?.user ?? null }, error: null };
}

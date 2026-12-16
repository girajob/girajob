import { getUserFast } from "@/lib/auth-fast";
import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/_authenticated")({
  ssr: false,
  beforeLoad: async () => {
    const { data } = await getUserFast();
    if (!data.user) throw redirect({ to: "/auth" });
  },
  component: () => <Outlet />,
});

import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { myBookingsQuery } from "@/lib/pro-queries";
import { recadosLinkVisible } from "@/lib/recados";
import { MessageSquare } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";

/**
 * Worker: link to Recados with the unread count (urgent unanswered in red). Shown only with something unread or
 * around a hired event (3 h before to 24 h after); otherwise the history is in Perfil › Recados.
 */
export function RecadosLink({ className, only }: { className?: string; only?: "urgent" | "normal" }) {
  const q = useQuery({
    queryKey: ["my-recados"],
    refetchInterval: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_messages");
      if (error) throw error;
      return data ?? [];
    },
  });
  const bookings = useQuery(myBookingsQuery);
  const rows = q.data ?? [];
  const unread = rows.filter((r) => !r.read_at).length;
  if (!rows.length || !recadosLinkVisible(unread, bookings.data ?? [])) return null;
  const urgent = rows.some((r) => r.priority === "urgente" && !r.response && !r.read_at);
  if ((only === "urgent" && !urgent) || (only === "normal" && urgent)) return null;
  return (
    <Link to="/profissional/recados" className={cn("flex items-center gap-2 rounded-2xl border bg-card p-3 text-sm font-semibold shadow-card", urgent && "border-destructive bg-destructive/10 text-destructive", className)}>
      <MessageSquare className="size-5" />
      <span className="flex-1">{urgent ? "Você tem um recado urgente" : unread ? `${unread} ${unread === 1 ? "recado novo" : "recados novos"}` : "Recados das empresas"}</span>
      {unread > 0 && <span className={cn("rounded-full px-2 py-0.5 text-xs font-extrabold", urgent ? "bg-destructive text-destructive-foreground" : "bg-primary text-primary-foreground")}>{unread}</span>}
    </Link>
  );
}

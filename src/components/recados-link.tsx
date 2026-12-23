import { Link } from "@tanstack/react-router";
import { useQuery } from "@tanstack/react-query";
import { MessageSquare } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";

/** Worker: link to Recados with the unread count (urgent unanswered in red). Hidden when there is no recado yet. */
export function RecadosLink({ className }: { className?: string }) {
  const q = useQuery({
    queryKey: ["my-recados"],
    refetchInterval: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_messages");
      if (error) throw error;
      return data ?? [];
    },
  });
  const rows = q.data ?? [];
  if (!rows.length) return null;
  const unread = rows.filter((r) => !r.read_at).length;
  const urgent = rows.some((r) => r.priority === "urgente" && !r.response && !r.read_at);
  return (
    <Link to="/profissional/recados" className={cn("flex items-center gap-2 rounded-2xl border bg-card p-3 text-sm font-semibold shadow-card", urgent && "border-destructive bg-destructive/10 text-destructive", className)}>
      <MessageSquare className="size-5" />
      <span className="flex-1">{urgent ? "Você tem um recado urgente" : unread ? `${unread} ${unread === 1 ? "recado novo" : "recados novos"}` : "Recados das empresas"}</span>
      {unread > 0 && <span className={cn("rounded-full px-2 py-0.5 text-xs font-extrabold", urgent ? "bg-destructive text-destructive-foreground" : "bg-primary text-primary-foreground")}>{unread}</span>}
    </Link>
  );
}

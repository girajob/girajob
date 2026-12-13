import { createFileRoute, Outlet, redirect } from "@tanstack/react-router";
import { CalendarDays, Compass, FileText, Home, User } from "lucide-react";
import { AppShell } from "@/components/shell";
import { HiredCelebration } from "@/components/hired-celebration";
import { meQuery } from "@/lib/session";
import { missingRequired, myConsentsQuery } from "@/lib/consents";

export const Route = createFileRoute("/_authenticated/profissional")({
  beforeLoad: async ({ context, location }) => {
    const me = await context.queryClient.ensureQueryData(meQuery);
    if (!me?.roles.includes("professional")) throw redirect({ to: "/inicio" });
    const free = ["/profissional/cadastro", "/profissional/perfil"];
    if (me.profile?.status === "incomplete" && !free.includes(location.pathname))
      throw redirect({ to: "/profissional/cadastro" });
    // Required terms first. If consents can't be read (e.g. the table isn't there yet), let the person in.
    if (!["/profissional/termos", "/profissional/cadastro"].includes(location.pathname)) {
      const rows = await context.queryClient.ensureQueryData(myConsentsQuery).catch(() => null);
      if (rows && missingRequired(rows).length) throw redirect({ to: "/profissional/termos" });
    }
  },
  component: () => (
    <AppShell
      badge="Profissional"
      nav={[
        { to: "/profissional", label: "Início", icon: Home, exact: true },
        { to: "/profissional/explorar", label: "Explorar", icon: Compass },
        { to: "/profissional/candidaturas", label: "Candidaturas", icon: FileText },
        { to: "/profissional/agenda", label: "Agenda", icon: CalendarDays },
        { to: "/profissional/perfil", label: "Perfil", icon: User },
      ]}
    >
      <Outlet />
      <HiredCelebration />
    </AppShell>
  ),
});

import { createFileRoute, Link, Outlet } from "@tanstack/react-router";
import { LogOut } from "lucide-react";
import { useMe } from "@/lib/session";
import { useSignOut } from "@/components/shell";

export const Route = createFileRoute("/_authenticated/portaria")({
  head: () => ({ meta: [{ title: "Portaria — GiraJob" }] }),
  component: GateLayout,
});

/** Phone-first area for the company's gate people (and the owner). Every read is checked in the database. */
function GateLayout() {
  const { data: me } = useMe();
  const signOut = useSignOut();
  return (
    <div className="min-h-dvh bg-background">
      <header className="sticky top-0 z-20 flex items-center gap-3 bg-sidebar px-4 py-3 text-sidebar-foreground print:hidden">
        <Link to="/portaria" className="font-display text-lg font-extrabold">Gira<span className="text-[#f07a2e]">Job</span></Link>
        <span className="rounded-md bg-sidebar-accent px-2 py-0.5 text-[11px] font-bold tracking-wider">PORTARIA</span>
        <span className="ml-auto truncate text-sm opacity-80">{me?.profile?.full_name ?? ""}</span>
        <button type="button" onClick={() => void signOut()} aria-label="Sair" className="grid size-10 place-items-center rounded-xl hover:bg-sidebar-accent"><LogOut className="size-5" /></button>
      </header>
      <main className="mx-auto max-w-2xl p-4 print:max-w-none print:p-0"><Outlet /></main>
    </div>
  );
}

import { useState, type ReactNode } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { LogOut, Menu, type LucideIcon } from "lucide-react";
import { entryScripts, versionTag } from "@/lib/app-update";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { supabase } from "@/integrations/supabase/client";
import { Logo } from "@/components/gj";
import { Button } from "@/components/ui/button";

/**
 * group: a heading shown above the first item of each group (desktop and the mobile menu).
 * count/alert: a small number beside the item (red when alert). mobile: item kept in the phone tab bar
 * when the menu is long; the rest open from "Menu".
 */
export type NavItem = { to: string; label: string; icon: LucideIcon; exact?: boolean; group?: string; count?: number | undefined; alert?: boolean; mobile?: boolean };

function NavLinks({ nav, onPick }: { nav: NavItem[]; onPick?: () => void }) {
  return (
    <>
      {nav.map((n, i) => (
        <div key={n.to} className="contents">
          {n.group && n.group !== nav[i - 1]?.group && (
            <p className={cn("px-3 pb-1 text-[11px] font-bold uppercase tracking-wider opacity-60", i > 0 && "pt-4")}>{n.group}</p>
          )}
          <Link to={n.to as never} activeOptions={{ exact: !!n.exact }} onClick={onPick}
            className="flex items-center gap-3 rounded-xl px-3 py-2 text-sm font-semibold opacity-80 transition hover:bg-sidebar-accent hover:opacity-100"
            activeProps={{ className: "bg-sidebar-accent !opacity-100 text-sidebar-primary" }}>
            <n.icon className="size-5" /> {n.label}
            {!!n.count && (
              <span className={cn("ml-auto min-w-5 rounded-full px-1.5 text-center text-[11px] font-bold leading-5", n.alert ? "bg-destructive text-white" : "text-[#ffb48a]")}
                aria-label={`${n.count} pendente${n.count > 1 ? "s" : ""}`}>{n.count}</span>
            )}
          </Link>
        </div>
      ))}
    </>
  );
}

export function useSignOut() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  return async () => {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    navigate({ to: "/auth", replace: true });
  };
}

/** Mobile: bottom tab bar. Desktop: dark sidebar. */
export function AppShell({ nav, children, badge, brand }: { nav: NavItem[]; children: ReactNode; badge?: string; brand?: ReactNode }) {
  const signOut = useSignOut();
  const [menu, setMenu] = useState(false);
  const long = nav.length > 5;
  const tabs = long ? nav.filter((n) => n.mobile).slice(0, 4) : nav;
  return (
    <div className="min-h-screen md:flex print:block print:min-h-0">
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col bg-sidebar p-4 text-sidebar-foreground md:flex print:hidden">
        <div className="px-2 py-2"><Logo light /></div>
        {badge && <span className="mx-2 mt-1 w-fit rounded-full bg-sidebar-accent px-2 py-0.5 text-[11px] font-bold">{badge}</span>}
        {brand && <div className="mx-2 mt-4">{brand}</div>}
        <nav className="mt-6 flex flex-1 flex-col gap-1 overflow-y-auto">
          <NavLinks nav={nav} />
        </nav>
        <Button variant="ghost" className="justify-start text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground" onClick={signOut}>
          <LogOut /> Sair
        </Button>
      </aside>
      {/* min-w-0: a wide table scrolls inside its box instead of widening the page (phones zoomed out). */}
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-20 flex items-center justify-between border-b bg-background/90 px-4 py-3 backdrop-blur md:hidden print:hidden">
          {brand ?? <Logo />}
          <Button size="sm" variant="ghost" onClick={signOut} aria-label="Sair"><LogOut /></Button>
        </header>
        <main className="mx-auto max-w-6xl px-4 pb-28 pt-5 md:px-8 md:pb-10 md:pt-8 print:max-w-none print:p-0">{children}</main>
      </div>
      <nav className="fixed inset-x-0 bottom-0 z-30 grid border-t bg-card md:hidden print:hidden" style={{ gridTemplateColumns: `repeat(${tabs.length + (long ? 1 : 0)}, minmax(0,1fr))` }}>
        {tabs.map((n) => (
          <Link key={n.to} to={n.to as never} activeOptions={{ exact: !!n.exact }}
            className="flex flex-col items-center gap-0.5 py-2 text-[11px] font-semibold text-muted-foreground"
            activeProps={{ className: "!text-primary" }}>
            <n.icon className="size-5" /> {n.label}
          </Link>
        ))}
        {long && (
          <button type="button" onClick={() => setMenu(true)} className="flex flex-col items-center gap-0.5 py-2 text-[11px] font-semibold text-muted-foreground">
            <Menu className="size-5" /> Menu
          </button>
        )}
      </nav>
      {long && (
        <Sheet open={menu} onOpenChange={setMenu}>
          <SheetContent side="left" className="w-72 overflow-y-auto bg-sidebar p-4 text-sidebar-foreground">
            <SheetHeader><SheetTitle className="text-sidebar-foreground">Menu</SheetTitle></SheetHeader>
            <nav className="mt-4 flex flex-col gap-1"><NavLinks nav={nav} onPick={() => setMenu(false)} /></nav>
            <AppVersion />
          </SheetContent>
        </Sheet>
      )}
    </div>
  );
}

/** "Versão abc123" at the end of the menu: the tag of the code this phone is running, to check a publish reached it. */
function AppVersion() {
  const tag = typeof document === "undefined" ? "" : versionTag(entryScripts(document.documentElement.outerHTML));
  return tag ? <p className="mt-6 text-center text-xs text-sidebar-foreground/50">Versão {tag}</p> : null;
}

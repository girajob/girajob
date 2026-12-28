import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";
import { entryScripts, hasNewVersion } from "@/lib/app-update";
import { claimModuleReload, isModuleLoadError } from "@/lib/module-recovery";

import { supabase } from "@/integrations/supabase/client";
import { clearRef, pendingRef, readRef, saveRef } from "@/lib/share";
import { Toaster } from "@/components/ui/sonner";
import { PullToRefresh } from "@/components/pull-refresh";
import { applyTheme, fetchTheme } from "@/lib/theme";
import { applyColorMode, COLOR_MODE_SCRIPT } from "@/lib/color-mode";
import { registerNoticesWorker } from "@/lib/push";
import { captureInstallPrompt } from "@/lib/install";
import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { installBottomBarFix } from "@/lib/ios-bar";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Página não encontrada</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Esta página não existe ou foi movida.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Voltar ao início
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  const moduleFailed = isModuleLoadError(error);
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);
  useEffect(() => {
    if (!moduleFailed || !navigator.onLine) return;
    try {
      if (claimModuleReload(window.sessionStorage, Date.now())) window.location.reload();
    } catch { /* The retry button remains available when browser storage is blocked. */ }
  }, [moduleFailed]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          Esta página não carregou
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {moduleFailed ? "Não foi possível baixar esta tela. Confira sua conexão e tente novamente." : "Algo deu errado. Tente novamente ou volte ao início."}
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              if (moduleFailed) {
                window.location.reload();
                return;
              }
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Tentar de novo
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Voltar ao início
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { name: "google-site-verification", content: "9nKHcm0sQMZwHVs1Eqi7mtaebZhJJ-IuF-3izGz6En4" },
      { title: "GiraJob — trabalhos em eventos, bares e restaurantes" },
      { name: "description", content: "Encontre e contrate profissionais para eventos, festas, bares e restaurantes." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { property: "og:site_name", content: "GiraJob" },
      { property: "og:title", content: "GiraJob — trabalhos em eventos, bares e restaurantes" },
      { property: "og:description", content: "Encontre e contrate profissionais para eventos, festas, bares e restaurantes." },
      { property: "og:image", content: "https://girajob.com.br/og-girajob.png" },
      { name: "twitter:image", content: "https://girajob.com.br/og-girajob.png" },
      { name: "theme-color", content: "#170F2E" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-title", content: "GiraJob" },
      { name: "apple-mobile-web-app-status-bar-style", content: "black" },
    ],
    links: [
      {
        rel: "stylesheet",
        href: appCss,
      },
      { rel: "icon", href: "/favicon-32.png", type: "image/png", sizes: "32x32" },
      { rel: "icon", href: "/favicon.ico", sizes: "any" },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,600;12..96,700;12..96,800&family=Manrope:wght@400;500;600;700&display=swap",
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

const BOOT_SCRIPT = `(function(){if(!/^\\/(inicio|profissional|contratante|admin|vendedor|socio|portaria)(\\/|$)/.test(location.pathname))return;var d=document.createElement("div");d.id="gj-boot";d.setAttribute("aria-hidden","true");d.innerHTML='<img src="/icon-192.png" alt="" width="72" height="72" style="border-radius:18px"><div class="gj-boot-bar"></div>';document.body.appendChild(d);setTimeout(function(){d.remove();},20000);})();`;

function removeBoot() {
  document.getElementById("gj-boot")?.remove();
}

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="pt-BR" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body style={{ backgroundColor: "var(--background, #fcf8f2)" }}>
        {/* Opening screen for the signed-in areas, drawn on the phone only (they would be blank until the app loads).
            Created by this script, not by React, so hydration never sees it; RootComponent removes it when the first
            screen is ready. Public pages arrive already drawn and never get it. */}
        {/* Dark mode before the first paint (signed-in areas only); rules in src/lib/color-mode.ts. */}
        <script dangerouslySetInnerHTML={{ __html: COLOR_MODE_SCRIPT }} />
        <script dangerouslySetInnerHTML={{ __html: BOOT_SCRIPT }} />
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const router = useRouter();
  useEffect(() => {
    void fetchTheme().then(applyTheme).catch(() => {});
    void registerNoticesWorker().catch(() => {});
  }, []);
  useEffect(() => { captureInstallPrompt(); }, []);
  // Dark mode only inside the signed-in areas: re-checked on every page change (public pages stay light).
  useEffect(() => {
    applyColorMode(router.state.location.pathname);
    return router.subscribe("onResolved", (e) => applyColorMode(e.toLocation.pathname));
  }, [router]);
  useEffect(() => installBottomBarFix(), []);
  // A tapped notice (sw.js) asks the open app to show its page.
  useEffect(() => {
    if (typeof navigator === "undefined" || !navigator.serviceWorker) return;
    const onMessage = (e: MessageEvent) => {
      const d = e.data as { type?: string; url?: string } | null;
      if (d?.type !== "gj-open" || typeof d.url !== "string" || !d.url.startsWith("/") || d.url.startsWith("//")) return;
      void router.navigate({ href: d.url });
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, [router]);
  // Take the opening screen away once the first screen is ready (or failed: the error screen shows instead).
  useEffect(() => {
    if (!router.state.isLoading && router.state.status === "idle") removeBoot();
    const off = router.subscribe("onResolved", removeBoot);
    return off;
  }, [router]);
  // The installed app can stay in memory for days: when it comes back to the screen, reload if a new version was published.
  useEffect(() => {
    let last = 0;
    const current = () => [...document.querySelectorAll<HTMLScriptElement>('script[src*="/assets/"]')].map((s) => new URL(s.src).pathname).sort();
    const check = async () => {
      if (document.visibilityState !== "visible" || Date.now() - last < 60_000) return;
      last = Date.now();
      try {
        const html = await (await fetch("/", { cache: "no-store", credentials: "same-origin" })).text();
        if (!hasNewVersion(current(), entryScripts(html))) return;
        const busy = document.querySelector('[role="dialog"]') || (document.activeElement && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName));
        let lastReload = 0;
        try { lastReload = Number(sessionStorage.getItem("gj-update-reload") || 0); } catch { /* private mode */ }
        if (busy || Date.now() - lastReload < 10 * 60_000) return;
        try { sessionStorage.setItem("gj-update-reload", String(Date.now())); } catch { /* private mode */ }
        window.location.reload();
      } catch { /* offline: try again next time */ }
    };
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    return () => { document.removeEventListener("visibilitychange", check); window.removeEventListener("focus", check); };
  }, []);
  // Referral code from any link (?ref=ABC234), used once after sign-in.
  useEffect(() => {
    const r = readRef(window.location.search);
    if (r) saveRef(r);
    const useRef = () => {
      const code = pendingRef();
      if (code) void supabase.rpc("set_referrer", { _code: code }).then(({ error }) => { if (!error) clearRef(); });
    };
    void supabase.auth.getSession().then(({ data }) => { if (data.session) useRef(); });
    const { data } = supabase.auth.onAuthStateChange((event) => { if (event === "SIGNED_IN") useRef(); });
    return () => data.subscription.unsubscribe();
  }, []);
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event !== "SIGNED_IN" && event !== "SIGNED_OUT" && event !== "USER_UPDATED") return;
      if (event === "SIGNED_OUT") queryClient.clear();
      else queryClient.invalidateQueries();
      router.invalidate();
    });
    return () => data.subscription.unsubscribe();
  }, [queryClient, router]);

  return (
    <QueryClientProvider client={queryClient}>
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      <Outlet />
      <Toaster richColors position="top-center" />
      <PullToRefresh />
    </QueryClientProvider>
  );
}

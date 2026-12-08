import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  // Keep fetched data fresh for 15 s so moving between screens doesn't refetch everything; screens still
  // invalidate their queries after each change.
  const queryClient = new QueryClient({ defaultOptions: { queries: { staleTime: 15_000, retry: 1 } } });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    // Start loading a screen's code when the link is hovered or touched.
    defaultPreload: "intent",
    defaultPreloadStaleTime: 0,
  });

  return router;
};

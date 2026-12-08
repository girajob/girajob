import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { getMapSession } from "@/lib/geocode.functions";

/** Token for the map images. `ready` turns true once we know whether the map provider is available. */
export function useMapToken() {
  const fetchSession = useServerFn(getMapSession);
  const q = useQuery({ queryKey: ["map-session"], queryFn: () => fetchSession(), staleTime: 6 * 60 * 60 * 1000, retry: 1 });
  return { token: q.data?.token ?? null, ready: !q.isLoading };
}

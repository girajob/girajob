/** Browsers use different messages when a lazy page's JavaScript cannot load. */
export function isModuleLoadError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : typeof error === "string" ? error : "";
  return /importing a module script failed|failed to fetch dynamically imported module|error loading dynamically imported module|loading chunk .+ failed/i.test(message);
}

const RETRY_KEY = "gj-module-reload";
const RETRY_INTERVAL_MS = 60_000;

/** Claim before reloading: a persistent failure must show the fallback, not loop. */
export function claimModuleReload(storage: Pick<Storage, "getItem" | "setItem">, now: number): boolean {
  try {
    const last = storage.getItem(RETRY_KEY);
    if (last !== null && now - Number(last) < RETRY_INTERVAL_MS) return false;
    storage.setItem(RETRY_KEY, String(now));
    return true;
  } catch {
    // Without a durable guard, only offer a user-initiated reload.
    return false;
  }
}
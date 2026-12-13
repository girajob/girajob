// "Puxar para atualizar" for the installed app: an installed web app (iPhone above all) has no reload button,
// so a pull down from the top of the page reloads it (fresh data and the newest version of the app).
export const PULL_READY_PX = 80;
export const PULL_MAX_PX = 120;

/** Finger moved dy px down from the top: how far the hint shows (resisting), and whether letting go reloads. */
export function pullState(dy: number) {
  if (dy <= 0) return { offset: 0, ready: false, progress: 0 };
  const offset = Math.min(PULL_MAX_PX, dy * 0.5);
  return { offset, ready: offset >= PULL_READY_PX * 0.5 && dy >= PULL_READY_PX * 1.5, progress: Math.min(1, dy / (PULL_READY_PX * 1.5)) };
}

/** Only in the installed app: browsers already have their own pull to refresh. */
export function isInstalledApp() {
  if (typeof window === "undefined") return false;
  const nav = navigator as Navigator & { standalone?: boolean };
  return window.matchMedia?.("(display-mode: standalone)").matches || !!nav.standalone;
}

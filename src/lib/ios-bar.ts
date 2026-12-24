/**
 * iPhone (Safari and the installed app) sometimes leaves the page's layout shorter than the screen after the keyboard
 * closes, so the bottom tab bar (position: fixed; bottom: 0) floats in the middle of the screen until the next reload.
 * barDrop() is how far the visible screen reaches below the layout's bottom; the tab bar is moved down by that much
 * (CSS variable --gj-bar-drop). Never moves it up, so with the keyboard open nothing changes.
 *
 * It is NOT recomputed while scrolling: Safari's toolbar and the bounce at the ends change the viewport by a few dozen
 * pixels for an instant, and following them made the bar (and the page) shake. Only a stuck gap of a real size counts,
 * checked once things settle (after the keyboard closes, a rotation, or a viewport resize that stops).
 */
export const MIN_STUCK_GAP = 60;

export function barDrop(innerHeight: number, vvTop: number, vvHeight: number) {
  const d = Math.round(vvTop + vvHeight - innerHeight);
  return d >= MIN_STUCK_GAP ? d : 0;
}

export function installBottomBarFix() {
  const vv = typeof window !== "undefined" ? window.visualViewport : null;
  if (!vv) return () => {};
  let last = -1;
  let timer: number | undefined;
  const apply = () => {
    const focused = document.activeElement;
    const typing = focused instanceof HTMLElement && (focused.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(focused.tagName));
    const d = typing ? 0 : barDrop(window.innerHeight, vv.offsetTop, vv.height);
    if (d === last) return;
    last = d;
    document.documentElement.style.setProperty("--gj-bar-drop", `${d}px`);
  };
  const settle = (ms: number) => () => { window.clearTimeout(timer); timer = window.setTimeout(apply, ms); };
  const onResize = settle(400);
  const onFocusOut = settle(450);
  vv.addEventListener("resize", onResize);
  document.addEventListener("focusout", onFocusOut);
  window.addEventListener("orientationchange", onFocusOut);
  apply();
  return () => {
    window.clearTimeout(timer);
    vv.removeEventListener("resize", onResize);
    document.removeEventListener("focusout", onFocusOut);
    window.removeEventListener("orientationchange", onFocusOut);
  };
}

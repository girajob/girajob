/**
 * iPhone (Safari and the installed app) sometimes leaves the page's layout shorter than the screen after the keyboard
 * closes, so the bottom tab bar (position: fixed; bottom: 0) floats in the middle of the screen until the next reload.
 * barDrop() is how far the visible screen reaches below the layout's bottom; the tab bar is moved down by that much
 * (CSS variable --gj-bar-drop). Never moves it up, so with the keyboard open nothing changes.
 */
export function barDrop(innerHeight: number, vvTop: number, vvHeight: number) {
  const d = Math.round(vvTop + vvHeight - innerHeight);
  return d > 1 ? d : 0;
}

export function installBottomBarFix() {
  const vv = typeof window !== "undefined" ? window.visualViewport : null;
  if (!vv) return () => {};
  const apply = () => document.documentElement.style.setProperty("--gj-bar-drop", `${barDrop(window.innerHeight, vv.offsetTop, vv.height)}px`);
  const later = () => { apply(); window.setTimeout(apply, 350); };
  vv.addEventListener("resize", apply);
  vv.addEventListener("scroll", apply);
  document.addEventListener("focusout", later);
  window.addEventListener("orientationchange", later);
  apply();
  return () => {
    vv.removeEventListener("resize", apply);
    vv.removeEventListener("scroll", apply);
    document.removeEventListener("focusout", later);
    window.removeEventListener("orientationchange", later);
  };
}

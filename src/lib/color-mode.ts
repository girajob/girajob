/** Light or dark look for the signed-in areas. Public pages always stay light.
 *  The choice is kept on this device only; until the person taps the icon, the phone's own setting decides. */
export type ColorMode = "light" | "dark";

export const COLOR_MODE_KEY = "gj-color-mode";

/** The signed-in areas: worker app, company portal, gate, admin, seller and partner panels. */
export const APP_PATH = /^\/(inicio|escolher-perfil|profissional|contratante|admin|vendedor|socio|portaria)(\/|$)/;

export function isAppPath(path: string): boolean {
  return APP_PATH.test(path);
}

/** The saved choice wins; with none, the phone's setting. */
export function resolveMode(saved: string | null, systemDark: boolean): ColorMode {
  if (saved === "dark" || saved === "light") return saved;
  return systemDark ? "dark" : "light";
}

/** Dark only inside the signed-in areas. */
export function modeForPath(path: string, mode: ColorMode): ColorMode {
  return isAppPath(path) && mode === "dark" ? "dark" : "light";
}

function readSaved(): string | null {
  try {
    return localStorage.getItem(COLOR_MODE_KEY);
  } catch {
    return null;
  }
}

function systemDark(): boolean {
  try {
    return window.matchMedia("(prefers-color-scheme: dark)").matches;
  } catch {
    return false;
  }
}

export function currentMode(): ColorMode {
  return resolveMode(readSaved(), systemDark());
}

/** Puts the page in the mode the person chose (or the phone's), for the path being shown. */
export function applyColorMode(path = window.location.pathname) {
  const dark = modeForPath(path, currentMode()) === "dark";
  document.documentElement.classList.toggle("dark", dark);
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
}

export function saveColorMode(mode: ColorMode) {
  try {
    localStorage.setItem(COLOR_MODE_KEY, mode);
  } catch {
    /* private mode: the choice lasts until the page closes */
  }
  applyColorMode();
  window.dispatchEvent(new Event("gj-color-mode"));
}

/** Runs before the first paint (in the page's HTML), so a dark screen never flashes white. Same rules as above. */
export const COLOR_MODE_SCRIPT = `(function(){try{if(!${APP_PATH.toString()}.test(location.pathname))return;var s=null;try{s=localStorage.getItem("${COLOR_MODE_KEY}")}catch(e){}var d=s==="dark"||(s!=="light"&&window.matchMedia&&window.matchMedia("(prefers-color-scheme: dark)").matches);if(d){document.documentElement.classList.add("dark");document.documentElement.style.colorScheme="dark";}}catch(e){}})();`;

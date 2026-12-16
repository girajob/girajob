// The installed app (iPhone home screen) can stay open for days with an old version in memory.
// When it comes back to the screen, compare the entry script of the live page with the one running; if it changed, reload (tested).

/** The app's entry scripts (hashed file names under /assets/) found in an HTML page. */
export function entryScripts(html: string): string[] {
  const out = new Set<string>();
  for (const m of html.matchAll(/<script[^>]+src="([^"]*\/assets\/[^"]+\.js)"/g)) out.add(m[1]!.replace(/^https?:\/\/[^/]+/, ""));
  return [...out].sort();
}

/** True when the live page runs other entry scripts than this one (a new version was published). */
export function hasNewVersion(current: string[], live: string[]): boolean {
  if (!current.length || !live.length) return false;
  return current.join("|") !== live.join("|");
}

/** Short tag of the running version (from the name of its main script), shown at the end of the menu so two phones can
 * be compared: the same tag means the same version. */
export function versionTag(scripts: string[]): string {
  const name = scripts.find((s) => /\/assets\/index-/.test(s)) ?? scripts[0] ?? "";
  const m = name.match(/-([A-Za-z0-9_]{6,})\.js$/);
  return m ? m[1]!.slice(0, 6) : "";
}

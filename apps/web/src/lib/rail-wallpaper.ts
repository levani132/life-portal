/**
 * LP-265 (owner, 2026-12-07, variant B): on a desktop the wallpaper lives in the rail only, the
 * same on every page, and the pages stay plain. The rail shows your own wallpaper, or, while
 * someone's portal is on screen, theirs. A portal tells the rail here instead of drawing the
 * full-screen picture it draws on a phone.
 */
type Listener = (src: string | null) => void;

let shown: { token: symbol; src: string } | null = null;
const listeners = new Set<Listener>();

/** The portal on screen (another person's) shows its picture in the rail; `null` lets it go. */
export function showInRail(token: symbol, src: string | null): void {
  if (src) shown = { token, src };
  else if (shown?.token === token) shown = null;
  else return;
  for (const listener of listeners) listener(shown?.src ?? null);
}

/** The picture a portal on screen asks for, if any; the rail's own falls back to yours. */
export function railWallpaperNow(): string | null {
  return shown?.src ?? null;
}

export function onRailWallpaper(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

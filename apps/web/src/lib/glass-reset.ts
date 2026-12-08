/**
 * LP-271: iOS's WebKit stops drawing a glass element's backdrop blur when the screen it sits on
 * comes back from a hidden fixed layer (a tab) or from a screen slide's picture, until something
 * later redraws it: seconds of see-through cards over the wallpaper (owner's recording,
 * 2026-12-08). Taking every blur away for two frames and giving it back makes WebKit draw it
 * afresh. `html[data-glass-reset]` is the switch (global.css).
 */
const ATTRIBUTE = 'data-glass-reset';
let pending = 0;

export function resetGlass(): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  cancelAnimationFrame(pending);
  root.setAttribute(ATTRIBUTE, '');
  pending = requestAnimationFrame(() => {
    pending = requestAnimationFrame(() => root.removeAttribute(ATTRIBUTE));
  });
}

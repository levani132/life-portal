/**
 * LP-265: on a desktop a scrollbar is thin and shows only while you hover what scrolls or scroll
 * it (owner, 2026-12-07; `global.css`, "Scrollbars"). CSS can tell hovering but not scrolling, so
 * whatever scrolls is marked `data-scrolling` for a moment after each scroll.
 */
const SHOWN_MS = 900;

export function startScrollbars(): () => void {
  const timers = new WeakMap<Element, number>();
  const onScroll = (event: Event) => {
    const target = event.target === document ? document.documentElement : event.target;
    if (!(target instanceof Element)) return;
    if (!target.hasAttribute('data-scrolling')) target.setAttribute('data-scrolling', '');
    window.clearTimeout(timers.get(target));
    timers.set(target, window.setTimeout(() => target.removeAttribute('data-scrolling'), SHOWN_MS));
  };
  document.addEventListener('scroll', onScroll, { capture: true, passive: true });
  return () => document.removeEventListener('scroll', onScroll, { capture: true });
}

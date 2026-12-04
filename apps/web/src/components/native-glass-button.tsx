'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { nativePluginAvailable } from '../lib/native';
import { NativeChrome, type NativeButtonSpec } from '../lib/native-chrome';

/**
 * LP-73: a header button drawn by iOS as a glass button (the back arrow, the bell). The web keeps
 * deciding everything: where it sits (an invisible stand-in of the same size holds its place in
 * the header, and its position is sent again as the header slides), its symbol, its label, its
 * badge and what a tap does. Without the plugin (the website, Android, older builds) the web
 * button itself is shown.
 */
type Entry = { spec: Omit<NativeButtonSpec, 'x' | 'y' | 'width' | 'height'>; el: HTMLElement; onTap: () => void };
const entries = new Map<string, Entry>();
let frame = 0;
let lastSent = '';
let listening = false;

/** The dialog on top, if any: only buttons inside it are drawn (a full-screen dialog such as the
 * new post page has its own Close; the page's buttons underneath must not show over it). */
const topDialog = (): Element | null => {
  const open = document.body.querySelectorAll('[aria-modal="true"]');
  return open.length ? open[open.length - 1] : null;
};
const dark = () => document.documentElement.dataset['theme'] === 'dark';

/** Whether at least half of the button is inside the screen and every container that clips it. */
function mostlyShown(el: HTMLElement, rect: DOMRect): boolean {
  let top = Math.max(rect.top, 0);
  let left = Math.max(rect.left, 0);
  let bottom = Math.min(rect.bottom, window.innerHeight);
  let right = Math.min(rect.right, window.innerWidth);
  // Visibility is inherited and can be turned back on below a hidden parent (the native camera hides
  // the whole page and shows only its own screen), so it is the button's own that counts.
  if (getComputedStyle(el).visibility === 'hidden') return false;
  for (let parent = el.parentElement; parent && parent !== document.body; parent = parent.parentElement) {
    const style = getComputedStyle(parent);
    if (style.display === 'none' || style.opacity === '0') return false;
    if (style.overflowX === 'visible' && style.overflowY === 'visible') continue;
    const box = parent.getBoundingClientRect();
    top = Math.max(top, box.top);
    left = Math.max(left, box.left);
    bottom = Math.min(bottom, box.bottom);
    right = Math.min(right, box.right);
    if (bottom <= top || right <= left) return false;
  }
  return (bottom - top) * (right - left) >= (rect.width * rect.height) / 2;
}

/** How long after a scroll, touch or resize the buttons keep being measured (the header settles). */
const FOLLOW_MS = 700;
let followUntil = 0;

/** Measures every button and sends the set when anything changed, every frame for a moment after
 * something that can move them; idle otherwise, so it costs nothing while the page is still. */
function tick() {
  frame = 0;
  if (!entries.size) return;
  const buttons: NativeButtonSpec[] = [];
  const top = topDialog();
  for (const { spec, el } of entries.values()) {
    if (top && !top.contains(el)) continue;
    const rect = el.getBoundingClientRect();
    // A button scrolled or slid out of sight (the header hidden), or clipped away by its container
    // (the new post page's camera, folded to nothing), is left out (LP-167).
    if (rect.width === 0 || rect.bottom <= 0 || !mostlyShown(el, rect)) continue;
    buttons.push({ ...spec, x: Math.round(rect.left), y: Math.round(rect.top), width: Math.round(rect.width), height: Math.round(rect.height) });
  }
  const message = JSON.stringify({ buttons, hidden: false, dark: dark() });
  if (message !== lastSent) {
    lastSent = message;
    void NativeChrome.setButtons(JSON.parse(message)).catch(() => undefined);
  }
  if (performance.now() < followUntil) frame = requestAnimationFrame(tick);
}

/** Something may have moved the buttons: follow them for a moment. */
function kick() {
  followUntil = performance.now() + FOLLOW_MS;
  if (!frame && entries.size) frame = requestAnimationFrame(tick);
}

function start() {
  if (!listening) {
    listening = true;
    void NativeChrome.addListener('buttonTap', ({ id }) => entries.get(id)?.onTap()).catch(() => undefined);
    for (const event of ['scroll', 'resize', 'touchend', 'touchmove', 'orientationchange']) {
      window.addEventListener(event, kick, { passive: true, capture: true });
    }
    // A dialog opening or closing hides or shows them; a theme change recolours them.
    new MutationObserver(kick).observe(document.body, { childList: true });
    new MutationObserver(kick).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'style'] });
  }
  kick();
}

function stopIfEmpty() {
  if (entries.size) return;
  if (frame) cancelAnimationFrame(frame);
  frame = 0;
  lastSent = '';
  void NativeChrome.setButtons({ buttons: [], hidden: true, dark: dark() }).catch(() => undefined);
}

export function NativeGlassButton({
  id,
  symbol,
  label,
  badge,
  title,
  dark,
  disabled,
  onTap,
  size = 40,
  width,
  children,
}: {
  id: string;
  symbol: string;
  label: string;
  badge?: string;
  /** Text beside the symbol. */
  title?: string;
  /** Always dark glass (over the camera). */
  dark?: boolean;
  disabled?: boolean;
  onTap: () => void;
  /** The stand-in's height (and width, unless `width` is given), in CSS pixels. */
  size?: number;
  width?: number;
  /** The web button, used where the plugin is not. */
  children: ReactNode;
}) {
  const [native, setNative] = useState(false);
  useEffect(() => setNative(nativePluginAvailable('NativeChrome')), []);
  const place = useRef<HTMLSpanElement>(null);
  const tap = useRef(onTap);
  tap.current = onTap;

  useEffect(() => {
    const el = place.current;
    if (!native || !el) return;
    entries.set(id, {
      spec: { id, symbol, label, ...(badge ? { badge } : {}), ...(title ? { title } : {}), ...(dark ? { dark } : {}), ...(disabled ? { disabled } : {}) },
      el,
      onTap: () => tap.current(),
    });
    start();
    return () => {
      entries.delete(id);
      stopIfEmpty();
    };
  }, [native, id, symbol, label, badge, title, dark, disabled]);

  if (!native) return <>{children}</>;
  return <span ref={place} aria-hidden className="inline-block shrink-0" style={{ width: width ?? size, height: size }} />;
}

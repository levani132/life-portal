'use client';

import { useEffect, useRef, useState } from 'react';
import { keyboardFrameState } from './keyboard-frame';

/**
 * LP-106: what iOS reports while a chat is pinned above the keyboard, shown live in the chat so a
 * screenshot of a wrong layout carries the numbers that caused it. Off unless switched on with a
 * triple tap on the chat's picture (kept on this device only). Shows only geometry.
 */
const KEY = 'lp.kbDebug';

function enabled(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

/** Three taps within a second turn the numbers on or off. */
export function useKeyboardDebugToggle(): { on: boolean; tap: () => void } {
  const [on, setOn] = useState(false);
  const taps = useRef<number[]>([]);
  useEffect(() => setOn(enabled()), []);
  const tap = () => {
    const now = Date.now();
    taps.current = [...taps.current.filter((at) => now - at < 1000), now];
    if (taps.current.length < 3) return;
    taps.current = [];
    const next = !enabled();
    try {
      if (next) localStorage.setItem(KEY, '1');
      else localStorage.removeItem(KEY);
    } catch {
      // Private mode: on for this page only.
    }
    setOn(next);
  };
  return { on, tap };
}

const px = (value: number | undefined) => (value === undefined ? '–' : String(Math.round(value)));

export function KeyboardDebug({ frame }: { frame: { top?: unknown; height?: unknown } | null }) {
  const [lines, setLines] = useState<string[]>([]);
  useEffect(() => {
    const read = () => {
      const vv = window.visualViewport;
      const box = document.querySelector('[data-kb-frame]')?.getBoundingClientRect();
      const composer = document.querySelector('[data-kb-composer]')?.getBoundingClientRect();
      const standalone = (navigator as { standalone?: boolean }).standalone || window.matchMedia('(display-mode: standalone)').matches;
      const root = getComputedStyle(document.documentElement);
      setLines([
        `${standalone ? 'app' : 'browser'} · screen ${screen.height} · inner ${window.innerHeight} · client ${document.documentElement.clientHeight}`,
        `vv h ${px(vv?.height)} · top ${px(vv?.offsetTop)} · pageTop ${px(vv?.pageTop)} · scale ${vv?.scale.toFixed(2)}`,
        `scrollY ${px(window.scrollY)} · shift ${root.getPropertyValue('--vv-top-shift') || '0'} · focus ${document.activeElement?.tagName ?? '-'}`,
        `frame set top ${frame ? String(frame.top) : 'off'} h ${frame ? String(frame.height) : '-'} · open ${keyboardFrameState.open} · tallest ${keyboardFrameState.tallest}`,
        `offset reported ${px(keyboardFrameState.reported)} · real ${px(keyboardFrameState.real)} · visual rects ${keyboardFrameState.visualRects}`,
        `frame box ${px(box?.top)}→${px(box?.bottom)} · composer bottom ${px(composer?.bottom)}`,
      ]);
    };
    read();
    const id = window.setInterval(read, 150);
    return () => window.clearInterval(id);
  }, [frame]);
  return (
    <pre className="pointer-events-none -mx-4 -mt-3 mb-2 whitespace-pre-wrap bg-warning-solid/15 px-3 py-1 text-[10px] leading-tight text-ink" aria-hidden>
      {lines.join('\n')}
    </pre>
  );
}

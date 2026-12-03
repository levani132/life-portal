'use client';

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import { haptic } from './haptics';

/** Where a dragged card would land: a column, just before a card (or at its end). */
export interface DropTarget {
  column: string;
  beforeId?: string;
}

export interface CardDrag {
  id: string;
  from: string;
  x: number;
  y: number;
  /** Where the finger or pointer holds the card, so it does not jump to its corner. */
  dx: number;
  dy: number;
  width: number;
}

/** A finger must rest this long before a card lifts; moving first is a scroll. */
const LONG_PRESS_MS = 350;
/** Movement that turns a press into a drag (mouse) or cancels the long press (touch). */
const MOUSE_SLOP = 5;
const TOUCH_SLOP = 8;
/** Near an edge, the board scrolls by itself while dragging. */
const EDGE = 48;
const SPEED = 14;

interface Pending {
  id: string;
  from: string;
  x: number;
  y: number;
  touch: boolean;
  element: HTMLElement;
  pointerId: number;
  timer: number;
}

/**
 * Spec 049: dragging the board's cards with a mouse (press and move) or a finger (hold, then
 * move). Columns are marked `data-column="<status>"` and cards `data-card="<id>"`.
 *
 * Two touch details matter (see CLAUDE.md): the non-passive `touchmove` listener is registered
 * when the board mounts, so a browser that sees no cancellable listener cannot hand the gesture to
 * scrolling and cancel the drag; and the card stays the same element the finger is on.
 */
export function useCardDrag(scroller: RefObject<HTMLElement | null>, onDrop: (id: string, from: string, target: DropTarget) => void) {
  const [drag, setDrag] = useState<CardDrag | null>(null);
  const [target, setTarget] = useState<DropTarget | null>(null);
  const live = useRef<{ drag: CardDrag | null; target: DropTarget | null }>({ drag: null, target: null });
  const pending = useRef<Pending | null>(null);
  const suppressClick = useRef(false);
  const dropRef = useRef(onDrop);
  dropRef.current = onDrop;

  const update = useCallback((next: CardDrag | null, nextTarget: DropTarget | null) => {
    live.current = { drag: next, target: nextTarget };
    setDrag(next);
    setTarget(nextTarget);
  }, []);

  const targetAt = useCallback((x: number, y: number, id: string): DropTarget | null => {
    const column = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-column]');
    if (!column?.dataset.column) return live.current.target;
    const cards = [...column.querySelectorAll<HTMLElement>('[data-card]')].filter((card) => card.dataset.card !== id);
    const before = cards.find((card) => {
      const rect = card.getBoundingClientRect();
      return y < rect.top + rect.height / 2;
    });
    return { column: column.dataset.column, ...(before?.dataset.card ? { beforeId: before.dataset.card } : {}) };
  }, []);

  const begin = useCallback(
    (from: Pending) => {
      const rect = from.element.getBoundingClientRect();
      const next: CardDrag = { id: from.id, from: from.from, x: from.x, y: from.y, dx: from.x - rect.left, dy: from.y - rect.top, width: rect.width };
      if (!from.touch) from.element.setPointerCapture?.(from.pointerId);
      haptic('select');
      update(next, { column: from.from, ...(nextSibling(from.element, from.id) ? { beforeId: nextSibling(from.element, from.id) } : {}) });
    },
    [update],
  );

  const clearPending = () => {
    if (pending.current) window.clearTimeout(pending.current.timer);
    pending.current = null;
  };

  // Registered at mount, never later: see the note above.
  useEffect(() => {
    const onTouchMove = (event: TouchEvent) => {
      if (live.current.drag && event.cancelable) event.preventDefault();
    };
    const onMove = (event: PointerEvent) => {
      const waiting = pending.current;
      if (waiting && !live.current.drag) {
        const moved = Math.hypot(event.clientX - waiting.x, event.clientY - waiting.y);
        if (waiting.touch) {
          if (moved > TOUCH_SLOP) clearPending();
        } else if (moved > MOUSE_SLOP) {
          clearPending();
          begin({ ...waiting, x: event.clientX, y: event.clientY });
        }
        return;
      }
      const current = live.current.drag;
      if (!current) return;
      const next = { ...current, x: event.clientX, y: event.clientY };
      update(next, targetAt(event.clientX, event.clientY, current.id));
    };
    const onUp = () => {
      clearPending();
      const { drag: current, target: landing } = live.current;
      if (!current) return;
      suppressClick.current = true;
      window.setTimeout(() => (suppressClick.current = false), 0);
      update(null, null);
      if (landing) dropRef.current(current.id, current.from, landing);
    };
    const onCancel = () => {
      clearPending();
      if (live.current.drag) update(null, null);
    };
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    return () => {
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
    };
  }, [begin, targetAt, update]);

  // Near an edge the board (sideways) and the page (up and down) scroll by themselves.
  const dragging = drag !== null;
  useEffect(() => {
    if (!dragging) return;
    let frame = 0;
    const step = () => {
      const current = live.current.drag;
      const box = scroller.current;
      if (current && box) {
        const rect = box.getBoundingClientRect();
        if (current.x < rect.left + EDGE) box.scrollLeft -= SPEED;
        else if (current.x > rect.right - EDGE) box.scrollLeft += SPEED;
        if (current.y < EDGE + 60) window.scrollBy(0, -SPEED);
        else if (current.y > window.innerHeight - EDGE) window.scrollBy(0, SPEED);
        const landing = targetAt(current.x, current.y, current.id);
        if (landing && (landing.column !== live.current.target?.column || landing.beforeId !== live.current.target?.beforeId)) update(current, landing);
      }
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [dragging, scroller, targetAt, update]);

  /** Spread on each card: `{...handlers(id, column)}`. */
  const handlers = useCallback(
    (id: string, column: string) => ({
      onPointerDown: (event: ReactPointerEvent<HTMLElement>) => {
        if (event.button !== 0) return;
        const touch = event.pointerType !== 'mouse';
        const element = event.currentTarget;
        const start: Pending = { id, from: column, x: event.clientX, y: event.clientY, touch, element, pointerId: event.pointerId, timer: 0 };
        if (touch) start.timer = window.setTimeout(() => {
          if (pending.current === start) {
            pending.current = null;
            begin(start);
          }
        }, LONG_PRESS_MS);
        pending.current = start;
      },
      onClickCapture: (event: React.MouseEvent) => {
        // The click that ends a drag does not open the card.
        if (suppressClick.current) {
          event.preventDefault();
          event.stopPropagation();
        }
      },
      onContextMenu: (event: React.MouseEvent) => {
        if (pending.current?.touch || live.current.drag) event.preventDefault();
      },
    }),
    [begin],
  );

  return { drag, target, handlers };
}

/** The card after `id` in its column, so lifting a card and dropping it in place changes nothing. */
function nextSibling(element: HTMLElement, id: string): string | undefined {
  const column = element.closest<HTMLElement>('[data-column]');
  if (!column) return undefined;
  const cards = [...column.querySelectorAll<HTMLElement>('[data-card]')];
  const at = cards.findIndex((card) => card.dataset.card === id);
  return at >= 0 ? cards[at + 1]?.dataset.card : undefined;
}

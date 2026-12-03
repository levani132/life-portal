'use client';

import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * A photo on the whole screen: a profile photo, opened from the profile, or the photos a workout
 * kept (LP-162), opened from its summary. Tap the ✕ or the dark around the photo, or Escape, to
 * close; with more than one photo, swipe sideways or use the arrows. Rendered at the document's
 * root so no tab's transform or overflow clips it.
 */
export function PhotoViewer({
  url,
  urls,
  start = 0,
  alt,
  onClose,
}: {
  url?: string;
  /** Several photos, shown one at a time from `start`. */
  urls?: string[];
  start?: number;
  alt: string;
  onClose: () => void;
}) {
  const list = urls?.length ? urls : url ? [url] : [];
  const [index, setIndex] = useState(
    Math.min(start, Math.max(0, list.length - 1)),
  );
  const touch = useRef<{ x: number; y: number } | null>(null);
  const many = list.length > 1;
  const go = (step: number) =>
    setIndex((now) => (now + step + list.length) % list.length);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
      else if (many && event.key === 'ArrowRight') go(1);
      else if (many && event.key === 'ArrowLeft') go(-1);
    };
    window.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose, many, list.length]);
  if (typeof document === 'undefined' || !list.length) return null;
  const shown = list[index] ?? list[0];
  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={alt}
      data-no-tab-swipe
      className="fixed inset-0 z-[80] flex items-center justify-center bg-black/90 p-4"
      onClick={onClose}
      onTouchStart={(event) => {
        const t = event.touches[0];
        touch.current = t ? { x: t.clientX, y: t.clientY } : null;
      }}
      onTouchEnd={(event) => {
        const from = touch.current;
        const t = event.changedTouches[0];
        touch.current = null;
        if (!many || !from || !t) return;
        const dx = t.clientX - from.x;
        if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(t.clientY - from.y))
          go(dx < 0 ? 1 : -1);
      }}
    >
      <button
        type="button"
        aria-label="Close"
        className="absolute right-4 top-[calc(var(--top-chrome)+0.75rem)] flex h-10 w-10 items-center justify-center rounded-full bg-white/15 text-white"
        onClick={onClose}
      >
        <X size={22} />
      </button>
      {/* eslint-disable-next-line @next/next/no-img-element -- a signed, short-lived link or a local object URL */}
      <img
        src={shown}
        alt={alt}
        className="max-h-full max-w-full rounded-2xl object-contain"
        onClick={(event) => many && event.stopPropagation()}
      />
      {many && (
        <>
          <button
            type="button"
            aria-label="Previous photo"
            className="absolute left-3 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-white"
            onClick={(event) => {
              event.stopPropagation();
              go(-1);
            }}
          >
            <ChevronLeft size={22} />
          </button>
          <button
            type="button"
            aria-label="Next photo"
            className="absolute right-3 top-1/2 flex h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full bg-white/15 text-white"
            onClick={(event) => {
              event.stopPropagation();
              go(1);
            }}
          >
            <ChevronRight size={22} />
          </button>
          <p className="absolute inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+1rem)] text-center text-sm text-white/80">
            {index + 1} / {list.length}
          </p>
        </>
      )}
    </div>,
    document.body,
  );
}

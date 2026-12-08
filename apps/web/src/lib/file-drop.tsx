'use client';

import { ImagePlus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * LP-265: files dragged in from the computer (photos, videos) are taken by whatever is open: the
 * new post, a chat, the AI coach. A drop anywhere counts while it is mounted and `enabled`, so a
 * near miss never makes the browser open the file instead of the app. Returns whether a drag with
 * files is over the window, for an overlay.
 */
export function useFileDrop(onFiles: (files: File[]) => void, enabled = true): boolean {
  const [dropping, setDropping] = useState(false);
  const latest = useRef(onFiles);
  latest.current = onFiles;
  useEffect(() => {
    if (!enabled) {
      setDropping(false);
      return;
    }
    let depth = 0;
    const carriesFiles = (event: DragEvent) => !!event.dataTransfer && Array.from(event.dataTransfer.types).includes('Files');
    const onEnter = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      depth += 1;
      setDropping(true);
    };
    const onOver = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    };
    const onLeave = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDropping(false);
    };
    const onDrop = (event: DragEvent) => {
      if (!carriesFiles(event)) return;
      event.preventDefault();
      depth = 0;
      setDropping(false);
      const files = Array.from(event.dataTransfer?.files ?? []);
      if (files.length) latest.current(files);
    };
    window.addEventListener('dragenter', onEnter);
    window.addEventListener('dragover', onOver);
    window.addEventListener('dragleave', onLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onEnter);
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('dragleave', onLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [enabled]);
  return dropping;
}

/** What a drag over the window shows: a dashed frame saying what a drop does. On `<body>`. */
export function DropOverlay({ label }: { label: string }) {
  if (typeof document === 'undefined') return null;
  return createPortal(
    <div aria-hidden className="pointer-events-none fixed inset-0 z-[90] flex items-center justify-center bg-surface/60 p-6 backdrop-blur-sm">
      <div className="flex h-full max-h-[32rem] w-full max-w-xl flex-col items-center justify-center gap-2 rounded-3xl border-2 border-dashed border-accent-solid bg-surface/85 text-accent">
        <ImagePlus size={36} />
        <p className="text-base font-semibold">{label}</p>
      </div>
    </div>,
    document.body,
  );
}

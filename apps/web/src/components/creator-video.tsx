'use client';

import { Film } from 'lucide-react';
import { useState } from 'react';
import { platformName } from '../lib/trybe';

/**
 * LP-352: how a creator's video is recognised, on Menu → Creator and the developer's per-creator
 * Performance page: Trybe's poster frame (9:16, from `cdn.jointrybe.com` only, checked by the API),
 * the first spoken line quoted (creator-written, so plain text only), the platform and date, and
 * the link code as small secondary text. Anything missing falls back quietly.
 */
export interface CreatorVideoFacts {
  code?: string;
  thumbnailUrl?: string;
  firstLine?: string;
  title?: string;
  platform?: string;
  submittedAt?: string;
}

const shortDate = (value: string) => new Date(`${value.slice(0, 10)}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

export function VideoThumb({ url, size = 'md' }: { url?: string; size?: 'sm' | 'md' }) {
  const [broken, setBroken] = useState(false);
  const box = `${size === 'sm' ? 'w-10' : 'w-16'} aspect-[9/16] shrink-0 overflow-hidden rounded-lg bg-ink/5`;
  if (!url || broken) {
    return (
      <span className={`${box} flex items-center justify-center text-ink-faint`} aria-hidden>
        <Film size={size === 'sm' ? 14 : 18} />
      </span>
    );
  }
  return (
    <span className={box}>
      {/* Trybe's public CDN (in the CSP's img-src); never stored by us. */}
      <img src={url} alt="" loading="lazy" referrerPolicy="no-referrer" className="h-full w-full object-cover" onError={() => setBroken(true)} />
    </span>
  );
}

/**
 * The thumbnail beside the line, date and code; `children` go under them, beside the thumbnail
 * (a short link). `below` spans the whole width under the thumbnail row, for anything that needs
 * the room (counts, a share link): beside a 64 px thumbnail a phone cut them off (LP-353).
 */
export function CreatorVideoSummary({
  video,
  size = 'md',
  children,
  below,
}: {
  video: CreatorVideoFacts;
  size?: 'sm' | 'md';
  children?: React.ReactNode;
  below?: React.ReactNode;
}) {
  const meta = [platformName(video.platform), video.submittedAt ? shortDate(video.submittedAt) : undefined].filter(Boolean).join(' · ');
  const row = (
    <div className="flex items-start gap-3">
      <VideoThumb url={video.thumbnailUrl} size={size} />
      <div className="min-w-0 flex-1 space-y-1">
        {video.firstLine ? (
          <p className="line-clamp-2 break-words text-sm font-medium">&ldquo;{video.firstLine}&rdquo;</p>
        ) : (
          <p className="truncate text-sm font-medium">{video.title || 'Your video'}</p>
        )}
        {(meta || video.code) && (
          <p className="truncate text-xs text-ink-faint">
            {meta}
            {meta && video.code ? ' · ' : ''}
            {video.code && <span className="font-mono">{video.code}</span>}
          </p>
        )}
        {children}
      </div>
    </div>
  );
  if (!below) return row;
  return (
    <div className="space-y-2">
      {row}
      {below}
    </div>
  );
}

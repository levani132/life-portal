'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { Bell, BellOff, Check, Images, Plus, User, Users } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { MORE_REACTIONS, QUICK_REACTIONS, type ChatMessage, type MessagesPage, type PostMedia, type SharedPostCard } from '@life-portal/shared-types';
import { api, ApiError } from '../lib/api';
import { haptic } from '../lib/haptics';
import { isDesktop } from '../lib/desk';
import { ErrorNote, Modal, Spinner } from './ui';

const errorText = (caught: unknown, fallback: string) => (caught instanceof ApiError ? caught.message : fallback);

/**
 * LP-266: a chat's options, dropped down from the name when it is tapped (portalled to <body>).
 * The whole screen dims and blurs, and only the name stays sharp above it, as a copy where it was
 * (owner, 2026-12-07: a veil from the header down left the desktop's columns sharp beside it).
 * Each option is one row, so more can be added: who it is (or the group's people), what a double
 * tap sends, what was shared, notifications.
 */
export function ChatOptions({
  conversationId,
  anchor,
  profileHref,
  onPeople,
  quickReaction,
  onQuickReaction,
  muted,
  onMute,
  onClose,
}: {
  conversationId: string;
  /** What was tapped (the name in the header): drawn sharp over the veil, the list under it. */
  anchor: HTMLElement;
  /** A direct chat: the other person's profile. */
  profileHref?: string;
  /** A group: its people and settings. */
  onPeople?: () => void;
  quickReaction: string;
  /** Absent when this chat can no longer be written to. */
  onQuickReaction?: (emoji: string) => Promise<void>;
  muted: boolean;
  onMute: () => void;
  onClose: () => void;
}) {
  const [shown, setShown] = useState(false);
  const [picking, setPicking] = useState(false);
  const [more, setMore] = useState(false);
  const [sharedOpen, setSharedOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = () => {
    setShown(false);
    setTimeout(onClose, 180);
  };
  useEffect(() => {
    const frame = requestAnimationFrame(() => setShown(true));
    const esc = (event: KeyboardEvent) => event.key === 'Escape' && close();
    document.addEventListener('keydown', esc);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('keydown', esc);
    };
  }, []);
  const choose = (emoji: string) => {
    haptic('select');
    setError(null);
    setMore(false);
    onQuickReaction?.(emoji)
      .then(() => setPicking(false))
      .catch((caught: unknown) => setError(errorText(caught, 'The double tap could not be changed.')));
  };
  const row = 'flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left transition-colors active:bg-ink/5';
  const choices = [...new Set([quickReaction, ...QUICK_REACTIONS])];
  const [rect] = useState(() => anchor.getBoundingClientRect());
  // On a desktop the list hangs from the name; on a phone it spans the screen under it.
  const [beside] = useState(() => isDesktop());
  const top = rect.bottom + 8;
  const copy = useCallback(
    (host: HTMLDivElement | null) => {
      if (!host || host.firstChild) return;
      const clone = anchor.cloneNode(true) as HTMLElement;
      clone.removeAttribute('id');
      clone.setAttribute('aria-hidden', 'true');
      clone.tabIndex = -1;
      host.append(clone);
    },
    [anchor],
  );
  return createPortal(
    <div className="fixed inset-0 z-[55]" data-no-tab-swipe>
      <button
        type="button"
        aria-label="Close"
        className={clsx('absolute inset-0 bg-surface/50 backdrop-blur-md transition-opacity duration-200', shown ? 'opacity-100' : 'opacity-0')}
        onClick={close}
      />
      {/* The name, sharp, exactly where it was; tapping it again closes. */}
      <div
        ref={copy}
        className="absolute cursor-pointer [&>*]:pointer-events-none"
        style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height }}
        onClick={close}
      />
      <div
        role="dialog"
        aria-label="Chat options"
        className={clsx(
          'card absolute origin-top overflow-y-auto overscroll-contain rounded-3xl p-2 shadow-2xl transition-[transform,opacity] duration-200 ease-out',
          beside ? 'w-[min(420px,calc(100vw-1.5rem))] origin-top-left' : 'inset-x-3 mx-auto max-w-2xl',
          shown ? 'translate-y-0 scale-100 opacity-100' : '-translate-y-3 scale-y-75 opacity-0',
        )}
        style={{ top, maxHeight: `calc(100dvh - ${top}px - 0.75rem)`, ...(beside ? { left: Math.max(12, rect.left) } : {}) }}
      >
        {profileHref && (
          <Link href={profileHref} className={row} onClick={close}>
            <User size={20} className="shrink-0 text-ink-muted" aria-hidden />
            <span className="font-medium">View profile</span>
          </Link>
        )}
        {onPeople && (
          <button type="button" className={row} onClick={() => (close(), onPeople())}>
            <Users size={20} className="shrink-0 text-ink-muted" aria-hidden />
            <span className="font-medium">People and settings</span>
          </button>
        )}
        <button type="button" className={row} onClick={() => setSharedOpen(true)}>
          <Images size={20} className="shrink-0 text-ink-muted" aria-hidden />
          <span className="font-medium">Shared photos and posts</span>
        </button>
        <button
          type="button"
          className={row}
          aria-expanded={picking}
          disabled={!onQuickReaction}
          onClick={() => setPicking(!picking)}
        >
          <span className="flex h-5 w-5 shrink-0 items-center justify-center text-lg leading-none" aria-hidden>
            {quickReaction}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block font-medium">Double tap</span>
            <span className="block text-xs text-ink-muted">Reacts with {quickReaction}, for both of you to change</span>
          </span>
        </button>
        {picking && (
          <div className="px-3 pb-2">
            <div className="flex flex-wrap items-center gap-1" role="listbox" aria-label="Double tap reacts with">
              {choices.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  role="option"
                  aria-selected={emoji === quickReaction}
                  className={clsx('flex h-11 w-11 items-center justify-center rounded-full text-2xl transition-transform active:scale-90', emoji === quickReaction && 'bg-accent-solid/15')}
                  onClick={() => choose(emoji)}
                >
                  {emoji}
                </button>
              ))}
              <button type="button" aria-label="More reactions" className="flex h-11 w-11 items-center justify-center rounded-full bg-ink/5 text-ink-muted" onClick={() => setMore(!more)}>
                <Plus size={20} />
              </button>
            </div>
            {more && (
              <div className="mt-2 grid grid-cols-8 gap-1">
                {MORE_REACTIONS.map((emoji) => (
                  <button key={emoji} type="button" className="flex h-10 items-center justify-center rounded-xl text-2xl active:bg-ink/5" onClick={() => choose(emoji)}>
                    {emoji}
                  </button>
                ))}
              </div>
            )}
            {error && <p className="pt-2 text-sm text-danger">{error}</p>}
          </div>
        )}
        <button type="button" className={row} aria-pressed={muted} onClick={() => (onMute(), close())}>
          {muted ? <BellOff size={20} className="shrink-0 text-ink-muted" aria-hidden /> : <Bell size={20} className="shrink-0 text-ink-muted" aria-hidden />}
          <span className="font-medium">{muted ? 'Unmute notifications' : 'Mute notifications'}</span>
          {muted && <Check size={18} className="ml-auto shrink-0 text-accent" aria-hidden />}
        </button>
      </div>
      {sharedOpen && <SharedInChat conversationId={conversationId} onClose={() => setSharedOpen(false)} />}
    </div>,
    document.body,
  );
}

/** LP-266: the photos, videos and posts shared in a chat, newest first, as a grid. */
function SharedInChat({ conversationId, onClose }: { conversationId: string; onClose: () => void }) {
  const [messages, setMessages] = useState<ChatMessage[] | null>(null);
  const [nextBefore, setNextBefore] = useState<string | undefined>();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [viewing, setViewing] = useState<PostMedia | null>(null);
  const load = (before?: string) => {
    setLoading(true);
    api
      .get<MessagesPage>(`/messages/conversations/${conversationId}/shared${before ? `?before=${before}` : ''}`)
      .then((page) => {
        setMessages((current) => [...(before ? (current ?? []) : []), ...page.messages]);
        setNextBefore(page.nextBefore);
      })
      .catch((caught: unknown) => setError(errorText(caught, 'What was shared could not be loaded.')))
      .finally(() => setLoading(false));
  };
  // Once per chat.
  useEffect(() => load(), [conversationId]);
  type Tile = { key: string; media: PostMedia; post?: undefined } | { key: string; post: Extract<SharedPostCard, { title: string }>; media?: undefined };
  const tiles = (messages ?? []).flatMap((message): Tile[] =>
    message.kind === 'media'
      ? (message.media ?? []).map((media) => ({ key: media.id, media }))
      : message.post && !('unavailable' in message.post)
        ? [{ key: message.id, post: message.post }]
        : [],
  );
  return (
    <Modal open onClose={viewing ? () => setViewing(null) : onClose} title={viewing ? (viewing.kind === 'video' ? 'Video' : 'Photo') : 'Shared in this chat'}>
      {viewing ? (
        viewing.kind === 'video' ? (
          <video src={viewing.url} poster={viewing.posterUrl} controls playsInline className="w-full rounded-2xl" />
        ) : (
          <img src={viewing.url} alt="" className="w-full rounded-2xl" />
        )
      ) : (
        <>
          {error && <ErrorNote message={error} />}
          {messages === null && !error && <Spinner />}
          {messages !== null && !tiles.length && <p className="py-6 text-center text-sm text-ink-muted">No photos, videos or posts in this chat yet.</p>}
          <div className="grid grid-cols-3 gap-1">
            {tiles.map((tile) =>
              tile.media ? (
                <button key={tile.key} type="button" className="relative aspect-square overflow-hidden rounded-lg bg-ink/5" onClick={() => setViewing(tile.media)} aria-label={tile.media.kind === 'video' ? 'Open the video' : 'Open the photo'}>
                  <img src={tile.media.kind === 'video' ? (tile.media.posterUrl ?? '') : tile.media.url} alt="" loading="lazy" className="h-full w-full object-cover" />
                  {tile.media.kind === 'video' && <span className="absolute bottom-1 right-1 rounded-full bg-surface/80 px-1.5 text-[10px] font-medium text-ink">Video</span>}
                </button>
              ) : tile.post ? (
                <Link key={tile.key} href={`/posts/${tile.post.id}`} className="relative flex aspect-square flex-col justify-end overflow-hidden rounded-lg border border-border bg-surface-raised p-2 text-left" onClick={onClose}>
                  {tile.post.thumbnailUrl && (
                    <img src={tile.post.thumbnailUrl} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
                  )}
                  <span className={clsx('relative line-clamp-2 text-xs font-medium', tile.post.thumbnailUrl && 'rounded-md bg-surface/80 px-1.5 py-0.5')}>{tile.post.title}</span>
                </Link>
              ) : null,
            )}
          </div>
          {nextBefore && (
            <button type="button" className="btn-ghost mt-3 w-full" disabled={loading} onClick={() => load(nextBefore)}>
              {loading ? 'Loading…' : 'Show older'}
            </button>
          )}
        </>
      )}
    </Modal>
  );
}

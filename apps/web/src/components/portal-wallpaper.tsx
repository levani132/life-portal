'use client';

import { useOfflineCopy } from '../lib/offline/use-offline-copy';
import { keptStartupProfile } from '../lib/offline/startup';
import clsx from 'clsx';
import { Check, ImagePlus, Trash2 } from 'lucide-react';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { PORTAL_WALLPAPERS, type MediaConfig, type PortalWallpaper, type SocialProfile } from '@life-portal/shared-types';
import { api } from '../lib/api';
import { revalidate, useApi } from '../lib/hooks';
import { prepareWallpaper, uploadMedia } from '../lib/media';
import { useSocialApi } from '../lib/social-hooks';
import { THEME_APPLIED_EVENT } from '../lib/theme-runtime';
import { keepWallpaper, keptWallpaper } from '../lib/wallpaper-cache';
import { ErrorNote, Modal } from './ui';
import { fetchStoredFile } from '../lib/stored-file';
import { useIsDesktop } from '../lib/desk';
import { showInRail } from '../lib/rail-wallpaper';

/** Where a wallpaper's picture is: a preset ships with the app, an own photo is a signed link. */
export function wallpaperSrc(wallpaper: PortalWallpaper): string {
  return 'preset' in wallpaper ? `/wallpapers/${wallpaper.preset}.jpg` : wallpaper.url;
}

/** Only one portal is on screen at a time; this is the one whose wallpaper owns the chrome. */
let chromeOwner: symbol | null = null;

/**
 * LP-275: the screen marks go a frame later, and only if no screen took them meanwhile. On a tab
 * switch the leaving screen let go before the coming one took hold, and for that moment the cards
 * and posts showed their look without a wallpaper (owner: they flickered).
 */
function releaseChrome() {
  requestAnimationFrame(() => {
    if (chromeOwner !== null) return;
    const root = document.documentElement;
    delete root.dataset.wallpaper;
    delete root.dataset.wallpaperTop;
    window.dispatchEvent(new Event(THEME_APPLIED_EVENT));
  });
}

/**
 * The portal's wallpaper (spec 048), fixed behind the whole screen like a phone's home screen.
 * While it is on screen the app's header turns see-through (`html[data-wallpaper]`), so on an
 * iPhone it runs under the status bar too; Android cannot draw there, so its status bar takes the
 * picture's top colour instead (`data-wallpaper-top`, read by `ThemeSync`). A veil of the theme's
 * own surface darkens (or, in light mode, lightens) the picture towards the bottom, the same on every
 * tab and at every scroll, so the picture never moves when you switch (owner, 2026-12-03).
 *
 * The picture itself is drawn on `<body>`, not where the component sits: pull-to-refresh and tab
 * swipes move the page with a transform, and a transform would carry a `fixed` picture along with
 * it (the pull showed the page's background above a dragged wallpaper). Only a marker stays here,
 * to tell whether this portal is the one on screen.
 */
export function PortalWallpaperLayer({
  wallpaper,
  variant = 'screen',
  own = false,
}: {
  wallpaper: PortalWallpaper;
  /** LP-78: your own wallpaper, which the app keeps on the phone for its first frame. */
  own?: boolean;
  /**
   * `screen`: a portal. `band`: Home, Messages and Search (owner, 2026-11-28 and 2026-12-02): the
   * same fixed picture, but the screen keeps its own look (its content is solid and slides over the
   * picture), so posts are not turned to glass (`data-wallpaper="band"` instead of `"on"`).
   */
  variant?: 'screen' | 'band';
}) {
  const host = useRef<HTMLSpanElement>(null);
  const pathname = usePathname();
  const src = wallpaperSrc(wallpaper);
  const [top, setTop] = useState<string | undefined>(() =>
    'preset' in wallpaper ? PORTAL_WALLPAPERS.find((each) => each.id === wallpaper.preset)?.top : undefined,
  );

  // LP-78: in the app, your own photo is kept on the phone (a fresh signed link fetches it).
  useEffect(() => {
    if (own && !('preset' in wallpaper)) void keepWallpaper(keyOf(wallpaper.url), wallpaper.url);
  }, [own, wallpaper]);

  // An own photo's top colour is measured once it loads (with CORS, so the canvas may read it).
  useEffect(() => {
    if ('preset' in wallpaper) {
      setTop(PORTAL_WALLPAPERS.find((each) => each.id === wallpaper.preset)?.top);
      return;
    }
    let cancelled = false;
    void topColour(wallpaper.url).then((colour) => {
      if (!cancelled) setTop(colour);
    });
    return () => {
      cancelled = true;
    };
  }, [wallpaper]);

  // LP-265 (variant B): on a desktop there is no full-screen picture; the rail shows the wallpaper
  // (yours, or this portal's while it is on screen), and the page stays plain.
  const desktop = useIsDesktop();
  useEffect(() => {
    if (!desktop || own) return;
    const token = Symbol('rail-wallpaper');
    const sync = () => {
      const node = host.current;
      showInRail(token, node && !node.closest('[inert]') ? src : null);
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.body, { attributes: true, attributeFilter: ['inert'], subtree: true });
    return () => {
      observer.disconnect();
      showInRail(token, null);
    };
  }, [desktop, own, src, pathname]);

  // The chrome follows whether this screen is the one shown: a kept tab that is hidden is `inert`,
  // so its wallpaper must not touch the header or the status bar.
  useEffect(() => {
    if (desktop) return;
    const token = Symbol('wallpaper');
    const root = document.documentElement;
    const layer = acquire(src);
    const sync = () => {
      const node = host.current;
      const visible = !!node && !node.closest('[inert]');
      // Straight on the nodes, in the same frame the tab shows (no re-render in between).
      show(layer, token, visible);
      if (visible) {
        chromeOwner = token;
        // `on` also turns the portal's posts to glass; a band leaves the screen as it is.
        root.dataset.wallpaper = variant === 'band' ? 'band' : 'on';
        if (top) root.dataset.wallpaperTop = top;
        else delete root.dataset.wallpaperTop;
      } else if (chromeOwner === token) {
        chromeOwner = null;
        releaseChrome();
      }
      window.dispatchEvent(new Event(THEME_APPLIED_EVENT));
    };
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.body, { attributes: true, attributeFilter: ['inert'], subtree: true });
    return () => {
      observer.disconnect();
      release(layer, token);
      if (chromeOwner === token) {
        chromeOwner = null;
        releaseChrome();
      }
    };
  }, [src, top, pathname, variant, desktop]);

  return <span ref={host} hidden />;
}

/**
 * One layer per picture, on `<body>`, shared by every screen that shows it (Home, Messages, Search
 * and your portal all show your wallpaper). The picture is drawn on `<body>`, not where a screen
 * sits: pull-to-refresh and tab swipes move the page with a transform, which would carry a `fixed`
 * picture along with it.
 *
 * A layer is never hidden (owner, 2026-11-29 and 2026-12-01): iOS drops the decoded pixels of a
 * hidden image, and decoding a full-screen photo again took about half a second on coming back.
 * While none of its screens is shown it is *covered* by the page's own colour and sits below the
 * shown one. Even covered, a phone may stop drawing it (it came back about 0.1 s late, owner,
 * 2026-12-02), which is why the tabs share one layer: moving between them never uncovers it.
 */
interface SharedLayer {
  key: string;
  /** Pending removal once no screen uses it (cancelled if one does again). */
  removal?: number;
  root: HTMLDivElement;
  cover: HTMLDivElement;
  owners: Map<symbol, boolean>;
}

const layers = new Map<string, SharedLayer>();

/** An own photo's link is signed per read, so two reads of the same photo differ only after `?`. */
const keyOf = (src: string) => src.split('?')[0];

function acquire(src: string): SharedLayer {
  const key = keyOf(src);
  const existing = layers.get(key);
  if (existing) {
    window.clearTimeout(existing.removal);
    existing.removal = undefined;
    return existing;
  }
  const root = document.createElement('div');
  root.setAttribute('aria-hidden', 'true');
  root.className = 'pointer-events-none fixed inset-0 overflow-hidden';
  root.style.zIndex = '-30';
  root.dataset.wallpaperLayer = 'away';
  const img = document.createElement('img');
  // LP-78: the copy kept on the phone draws in the first frame; if the phone has dropped it, the network.
  const kept = keptWallpaper(key);
  img.src = kept ?? src;
  if (kept) img.addEventListener('error', () => (img.src = src), { once: true });
  img.alt = '';
  img.className = 'wallpaper-picture absolute inset-0 h-full w-full object-cover object-top';
  img.decoding = 'async';
  img.setAttribute('fetchpriority', 'high');
  // Fully the page's own colour from two thirds down: the presets are drawn dark at the bottom,
  // and in light mode an 80% veil over that came out a muddy grey.
  const veil = document.createElement('div');
  veil.className = 'wallpaper-veil absolute inset-0 bg-gradient-to-b from-surface/10 via-surface/35 via-35% to-surface to-65%';
  // No veil that changes with scrolling (owner, 2026-12-03): each tab keeps its own scroll, so it
  // dimmed the picture differently per tab and the picture jumped on every switch. Content that is
  // read over it has its own glass or solid panel instead.
  const cover = document.createElement('div');
  cover.className = 'absolute inset-0 bg-surface';
  root.append(img, veil, cover);
  document.body.append(root);

  const layer: SharedLayer = { key, root, cover, owners: new Map() };
  layers.set(key, layer);
  return layer;
}

function show(layer: SharedLayer, token: symbol, visible: boolean) {
  layer.owners.set(token, visible);
  refresh(layer);
}

function refresh(layer: SharedLayer) {
  const on = [...layer.owners.values()].some(Boolean);
  layer.root.style.zIndex = on ? '-20' : '-30';
  layer.root.dataset.wallpaperLayer = on ? 'on' : 'away';
  layer.cover.style.display = on ? 'none' : 'block';
}

function release(layer: SharedLayer, token: symbol) {
  layer.owners.delete(token);
  refresh(layer);
  if (layer.owners.size > 0) return;
  // Not at once: on every navigation each screen lets go and takes hold again in the same commit,
  // and a new layer would have to be decoded and drawn again (the very delay this avoids).
  window.clearTimeout(layer.removal);
  layer.removal = window.setTimeout(() => {
    if (layer.owners.size > 0 || layers.get(layer.key) !== layer) return;
    layer.root.remove();
    layers.delete(layer.key);
  }, 2000);
}

/** Your own wallpaper behind a tab (Home, Messages, Search): one read, shared with the tab bar. */
export function OwnWallpaper({ enabled }: { enabled: boolean }) {
  const meLive = useSocialApi<SocialProfile>(enabled ? '/social/me?preview=normal&widgets=none' : null);
  // The wallpaper from the last start, at once, exactly as Home has it (LP-147): these tabs used to
  // wait for the profile to come back from the server, leaving them blank for seconds.
  const me = useOfflineCopy('social:me:startup', meLive, { startup: true, keep: keptStartupProfile });
  const wallpaper = enabled ? me.data?.wallpaper : undefined;
  return wallpaper ? <PortalWallpaperLayer wallpaper={wallpaper} variant="band" own /> : null;
}

/** The average colour of a picture's top edge, or nothing when it cannot be read. */
async function topColour(url: string): Promise<string | undefined> {
  try {
    const blob = await fetchStoredFile(url);
    if (!blob) return undefined;
    const bitmap = await createImageBitmap(blob);
    const canvas = document.createElement('canvas');
    canvas.width = 32;
    canvas.height = 2;
    const context = canvas.getContext('2d');
    if (!context) return undefined;
    context.drawImage(bitmap, 0, 0, bitmap.width, Math.max(1, Math.round(bitmap.height * 0.03)), 0, 0, 32, 2);
    bitmap.close();
    const data = context.getImageData(0, 0, 32, 2).data;
    const sum = [0, 0, 0];
    for (let i = 0; i < data.length; i += 4) for (let c = 0; c < 3; c++) sum[c] += data[i + c];
    const count = data.length / 4;
    return `#${sum.map((value) => Math.round(value / count).toString(16).padStart(2, '0')).join('')}`;
  } catch {
    return undefined;
  }
}

/**
 * Choosing the wallpaper: the ten drawn for the app, your own photo, or none. A photo is scaled
 * down and re-encoded on the device (which strips its location), then checked like a profile
 * photo before anyone sees it.
 */
export function WallpaperPicker({ open, current, onClose }: { open: boolean; current?: PortalWallpaper; onClose: () => void }) {
  const config = useApi<MediaConfig>(open ? '/media/config' : null);
  const input = useRef<HTMLInputElement>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = progress !== null;
  const chosen = current && 'preset' in current ? current.preset : current ? 'own' : null;

  async function save(body: { preset: string } | { mediaId: string } | null) {
    setError(null);
    try {
      if (body) await api.put('/social/me/wallpaper', body);
      else await api.delete('/social/me/wallpaper');
      await revalidate('/social');
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not change the wallpaper.');
    }
  }
  async function upload(file: File) {
    setError(null);
    try {
      const media = await prepareWallpaper(file);
      URL.revokeObjectURL(media.previewUrl);
      setProgress(0);
      const mediaId = await uploadMedia(media, setProgress, new AbortController().signal);
      await save({ mediaId });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not upload the photo.');
    } finally {
      setProgress(null);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Wallpaper" wide>
      <p className="mb-3 text-sm text-ink-muted">Shown behind your portal to everyone who can open it, like your profile photo.</p>
      <ul className="grid grid-cols-4 gap-2 sm:grid-cols-5">
        {PORTAL_WALLPAPERS.map((each) => (
          <li key={each.id}>
            <button
              type="button"
              disabled={busy}
              aria-pressed={chosen === each.id}
              aria-label={each.label}
              className={clsx(
                'relative block aspect-[9/19] w-full overflow-hidden rounded-xl border-2 transition active:scale-95',
                chosen === each.id ? 'border-accent-solid' : 'border-transparent',
              )}
              onClick={() => void save({ preset: each.id })}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- a small static file. */}
              <img src={`/wallpapers/${each.id}.jpg`} alt="" loading="lazy" className="h-full w-full object-cover object-top" />
              {chosen === each.id && (
                <span className="absolute right-1 top-1 flex h-5 w-5 items-center justify-center rounded-full bg-accent-solid text-on-accent">
                  <Check size={12} />
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        {config.data?.available && (
          <>
            <button type="button" className="btn-primary" disabled={busy} onClick={() => input.current?.click()}>
              <ImagePlus size={16} aria-hidden />
              {busy ? `Uploading… ${Math.round((progress ?? 0) * 100)}%` : chosen === 'own' ? 'Choose another photo' : 'Use your own photo'}
            </button>
            <input
              ref={input}
              type="file"
              accept="image/*"
              hidden
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file) void upload(file);
              }}
            />
          </>
        )}
        {current && (
          <button type="button" className="btn-ghost" disabled={busy} onClick={() => void save(null)}>
            <Trash2 size={16} aria-hidden />
            No wallpaper
          </button>
        )}
      </div>
      {error && <ErrorNote message={error} />}
    </Modal>
  );
}

import type { DashboardResponse, PostPage, SocialProfile } from '@life-portal/shared-types';
import { keptOwnProfile } from './own-posts';

/**
 * LP-147: what the app keeps on the device to draw Home in its first frame, before any answer
 * from the server (owner, 2026-12-03: like Facebook and Instagram, the last Home is kept for the
 * next start and replaced by the fresh one as soon as it arrives). Pure.
 *
 * - Home's widgets: only the Food and Training cards and summaries. Money, debts, stocks, items,
 *   personal plans and boards never stay on a device (spec 027), and the cross-widget nudges can
 *   name money, so they are dropped too.
 * - The feeds' first page: the newest posts, other people's included (this is the one place
 *   another person's post is kept; owner's decision 2026-12-03, in the privacy policy). Only the
 *   first few, and no next page, so nothing older is reached from a stale copy.
 * - Your own profile header, with your wallpaper, so the picture is there at once.
 *
 * Everything sits in the signed-in account's own store, which signing out deletes.
 */
export const STARTUP_WIDGETS = ['nutrition', 'training'] as const;
export const STARTUP_FEED_POSTS = 8;

export function keptDashboard(dashboard: DashboardResponse | null | undefined): DashboardResponse | undefined {
  if (!dashboard) return undefined;
  const allowed = (key: string) => (STARTUP_WIDGETS as readonly string[]).includes(key);
  return {
    generatedAt: dashboard.generatedAt,
    today: dashboard.today,
    cards: dashboard.cards.filter((card) => allowed(card.key)),
    displayCurrency: dashboard.displayCurrency,
    summaries: {
      ...(dashboard.summaries.nutrition ? { nutrition: dashboard.summaries.nutrition } : {}),
      ...(dashboard.summaries.training ? { training: dashboard.summaries.training } : {}),
    },
    attention: [],
  };
}

export function keptFeedPage(page: PostPage | null | undefined): PostPage | undefined {
  if (!page) return undefined;
  return { posts: (page.posts ?? []).slice(0, STARTUP_FEED_POSTS) };
}

export function keptStartupProfile(profile: SocialProfile | null | undefined): SocialProfile | undefined {
  const kept = keptOwnProfile(profile);
  if (!kept || !profile) return undefined;
  return {
    ...kept,
    ...(profile.wallpaper ? { wallpaper: profile.wallpaper } : {}),
    // Marks drawn beside the name, so the portal kept for its first frame matches the fresh one.
    ...(profile.verified ? { verified: true as const } : {}),
    ...(profile.official ? { official: true as const } : {}),
    ...(profile.isPage ? { isPage: true as const } : {}),
  };
}

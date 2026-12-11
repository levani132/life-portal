'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  ChevronRight,
  Layers,
  LockKeyhole,
  Settings,
  Sparkles,
  Plug,
  Flag,
  Users,
  Bell,
  Palette,
  Map,
  Bug,
  GitBranch,
  KanbanSquare,
  BarChart3,
  Database,
  BadgeCheck, MessageSquareWarning, LibraryBig, Dumbbell, Megaphone, Clapperboard } from 'lucide-react';
import { MODULES, type MyCreatorApplication, type MyPlan, type PortalState } from '@life-portal/shared-types';
import { todayLocal } from '../lib/local-day';
import { PlusInvite } from './plus-invite';
import { useAuth } from '../lib/auth-context';
import { useApi } from '../lib/hooks';
import { IdentitySwitcher } from './identity-switcher';
import { isTeam, openBugReport } from '../lib/team';
import { usePathname, useRouter } from 'next/navigation';
import { isDesktop, openRailMenu } from '../lib/desk';
export type MenuItem = { href: string; label: string; icon: typeof Users; badge?: string; onClick?: () => void };
export type MenuSection = { title: string; items: MenuItem[]; folded?: 'open' | 'closed' };

/**
 * Menu's groups, for the Menu screen and (LP-265) the desktop rail, which turns into this list
 * when Menu is pressed. A page's menu is shorter: its profile and blocked accounts.
 */
export function useMenuSections(): { sections: MenuSection[]; page: boolean; portal?: PortalState } {
  const { data } = useApi<PortalState>('/portal');
  const requests = useApi<{ count: number; more: boolean }>(
    data?.access.social ? '/social/requests/count' : null,
  );
  // LP-343: an approved creator's own page. The application is the person's, never a page's.
  const creator = useApi<MyCreatorApplication>(data && !data.page ? '/creators/me' : null);
  type Item = MenuItem;
  type Section = MenuSection;
  const team = isTeam(data?.cohort) && !data?.page;
  const developer = data?.cohort === 'developer';
  const foodAdmin = developer && !!data?.access.nutrition;
  // Owner, 2026-12-03: grouped, because the list had grown past reading. Everyone's sections come
  // first; the team's and the developer's fold away so they never push the rest down.
  const sections: Section[] = [
    {
      title: 'Social',
      items: [
        ...(data?.access.social
          ? [
              {
                href: requests.data?.count ? '/friends?tab=requests' : '/friends',
                label: 'Friends',
                icon: Users,
                ...(requests.data?.count ? { badge: `${requests.data.count}${requests.data.more ? '+' : ''}` } : {}),
              },
            ]
          : []),
        ...(data?.access.push && data.access.social ? [{ href: '/settings/notifications', label: 'Notifications', icon: Bell }] : []),
        // LP-90: asking for the verified mark (a person on Plus; pages have the official mark).
        ...(data?.access.social && !data.page ? [{ href: '/settings/verification', label: 'Verification', icon: BadgeCheck }] : []),
      ],
    },
    {
      title: 'Your app',
      items: [
        // Owner, 2026-12-07: everything you made in one place, shared like a page's library.
        ...(data?.access.nutrition || data?.access.training ? [{ href: '/library', label: 'My library', icon: LibraryBig }] : []),
        ...(creator.data?.status === 'approved' ? [{ href: '/settings/creator', label: 'Creator', icon: Clapperboard }] : []),
        { href: '/settings', label: 'Settings', icon: Settings },
        { href: '/settings/modules', label: 'Manage modules', icon: Layers },
        { href: '/setup', label: data?.setupCompleted ? 'Revisit setup' : 'Continue setup', icon: Sparkles },
        // LP-256: for everyone, and by shaking the phone. The team's reports go to the board.
        { href: '#report-bug', label: 'Report a problem', icon: Bug, onClick: () => openBugReport() },
      ],
    },
    {
      title: 'AI',
      items: [
        // Spec 053: this month's AI, for people with Food (pages cannot use it).
        ...(data?.access.nutrition && !data.page ? [{ href: '/settings/ai-usage', label: 'AI this month', icon: Sparkles }] : []),
        ...(data?.access.nutrition ? [{ href: '/settings/mcp', label: 'AI assistant connections', icon: Plug }] : []),
      ],
    },
    {
      title: 'Privacy and account',
      items: [
        { href: '/settings/privacy', label: 'Privacy and sharing', icon: LockKeyhole },
        { href: '/settings/data', label: 'Your data and account', icon: Database },
      ],
    },
    // Spec 049: the team's screens. Moderation and people administration stay the developer's.
    ...(team
      ? [
          {
            title: 'Team',
            // The team's daily screens: open until folded.
            folded: 'open' as const,
            items: [
              { href: '/settings/tasks', label: 'Tasks', icon: KanbanSquare },
              { href: '/settings/roadmap', label: 'Roadmap', icon: Map },
              { href: '/settings/errors', label: 'Errors', icon: Bug },
              { href: '/settings/sync-health', label: 'Sync health', icon: Flag },
            ],
          },
        ]
      : []),
    ...(developer
      ? [
          {
            title: 'People and content',
            folded: 'closed' as const,
            items: [
              { href: '/settings/people', label: 'People', icon: Users },
              { href: '/settings/access', label: 'Feature access', icon: Flag },
              { href: '/settings/numbers', label: 'Numbers', icon: BarChart3 },
              // Spec 059: where people come from, who pays and who stays.
              { href: '/settings/growth', label: 'Growth', icon: BarChart3 },
              // LP-256: what members reported (the shake or Menu).
              { href: '/settings/feedback', label: 'Feedback inbox', icon: MessageSquareWarning },
              // LP-279: creator applications, creator Plus and their Trybe figures.
              { href: '/settings/creators', label: 'Creators', icon: Megaphone },
              // LP-270: shared exercises renamed by hand (e.g. to the names other apps use).
              { href: '/settings/exercise-names', label: 'Exercise names', icon: Dumbbell },
              ...(data?.access.foodPosts && data.access.social && data.access.nutrition
                ? [
                    { href: '/settings/reports', label: 'Review queue', icon: Flag },
                    { href: '/settings/for-you-metrics', label: 'For You measurement', icon: Flag },
                  ]
                : []),
            ],
          },
          {
            title: 'AI administration',
            folded: 'closed' as const,
            items: foodAdmin
              ? [
                  { href: '/settings/ai', label: 'AI settings', icon: Sparkles },
                  { href: '/settings/ai-economics', label: 'AI economics', icon: BarChart3 },
                  { href: '/settings/meal-guess', label: 'Meal guess comparison', icon: Sparkles },
                ]
              : [],
          },
          {
            title: 'Platform',
            folded: 'closed' as const,
            items: [
              { href: '/settings/themes', label: 'Themes', icon: Palette },
              { href: '/settings/team-integrations', label: 'Team integrations', icon: GitBranch },
            ],
          },
        ]
      : []),
  ].filter((section) => section.items.length > 0);
  if (data?.page)
    return {
      page: true,
      portal: data,
      sections: [
        {
          title: 'The page',
          items: [
            { href: '/settings/profile', label: 'Edit the page’s profile', icon: Settings },
            { href: '/friends', label: 'Blocked accounts', icon: Users },
          ],
        },
      ],
    };
  return { sections, page: false, portal: data };
}

export function MenuContent() {
  const { logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  // Owner, 2026-12-07: on a desktop Menu is not a page: the rail is the menu. (Without social,
  // Menu is also the last tab, which stays mounted: hence the path, so each visit redirects.)
  useEffect(() => {
    if (pathname !== '/menu' || !isDesktop()) return;
    openRailMenu();
    router.replace('/');
  }, [router, pathname]);
  const { sections, portal: data } = useMenuSections();
  // LP-92: the invitation to Plus (the free week, the offer, or keeping a cancelled plan).
  const plan = useApi<MyPlan>(data?.access.nutrition && !data.page ? `/ai/plan?today=${todayLocal()}` : null);
  // Spec 040: acting as a page, the menu is the switcher and the page's own profile.
  if (data?.page) {
    return (
      <div className="mx-auto max-w-2xl">
        <IdentitySwitcher />
        <div className="card divide-y divide-border">
          <Link href="/settings/profile" className="flex min-h-16 items-center gap-3 px-5 py-4 hover:bg-surface-raised">
            <Settings size={20} className="text-accent" />
            <span className="flex-1">Edit the page’s profile</span>
            <ChevronRight size={18} className="text-ink-faint" />
          </Link>
          <Link href="/friends" className="flex min-h-16 items-center gap-3 px-5 py-4 hover:bg-surface-raised">
            <Users size={20} className="text-accent" />
            <span className="flex-1">Blocked accounts</span>
            <ChevronRight size={18} className="text-ink-faint" />
          </Link>
        </div>
        <p className="mt-4 text-xs text-ink-faint">
          A page publishes content only. To log food or a workout, or to change your own settings, switch back to yourself.
        </p>
      </div>
    );
  }
  return (
    <div className="mx-auto max-w-2xl">
      {/* LP-265: on a wide desktop the rail holds who you are and Menu's list. */}
      <div className="wide:hidden">
        <IdentitySwitcher />
      </div>
      {plan.data && (
        <div className="mb-3 empty:hidden">
          <PlusInvite plan={plan.data} />
        </div>
      )}
      <div className="space-y-6 wide:hidden">
        {sections.map((section) =>
          section.folded ? (
            <FoldedSection key={section.title} section={section} startOpen={section.folded === 'open'} />
          ) : (
            <section key={section.title}>
              <h2 className="mb-2 px-1 text-xs font-semibold uppercase tracking-wide text-ink-muted">{section.title}</h2>
              <MenuList items={section.items} />
            </section>
          ),
        )}
      </div>
      <h2 className="mb-3 mt-8 text-sm font-semibold wide:mt-2">Your modules</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        {MODULES.filter(
          (m) => data?.access[m.id] && data.selectedModules.includes(m.id),
        ).map((m) => (
          <Link
            key={m.id}
            href={m.href}
            className="card p-4 hover:border-info-solid/40"
          >
            {m.name}
            <p className="mt-1 text-xs text-ink-muted">{m.description}</p>
          </Link>
        ))}
      </div>
      <button type="button" className="btn mt-8 wide:hidden" onClick={() => void logout()}>
        Sign out
      </button>
    </div>
  );
}


function MenuList({ items }: { items: MenuItem[] }) {
  return (
    <div className="card divide-y divide-border">
      {items.map(({ href, label, icon: Icon, badge, onClick }) => {
        const inner = (
          <>
            <Icon size={20} className="text-accent" />
            <span className="flex-1">{label}</span>
            {badge && (
              <span role="img" className="rounded-full bg-info-solid px-2 py-0.5 text-[11px] font-semibold text-white" aria-label={`${badge} pending friend requests`}>
                {badge}
              </span>
            )}
            {!onClick && <ChevronRight size={18} className="text-ink-faint" />}
          </>
        );
        return onClick ? (
          <button key={href} type="button" onClick={onClick} className="flex min-h-16 w-full items-center gap-3 px-5 py-4 text-left hover:bg-surface-raised">
            {inner}
          </button>
        ) : (
          <Link key={href} href={href} className="flex min-h-16 items-center gap-3 px-5 py-4 hover:bg-surface-raised">
            {inner}
          </Link>
        );
      })}
    </div>
  );
}

const FOLD_KEY = 'lp.menu.open:';

/** The team's and the developer's groups: foldable, and remembered on this device. */
function FoldedSection({ section, startOpen }: { section: { title: string; items: MenuItem[] }; startOpen: boolean }) {
  const [open, setOpen] = useState(startOpen);
  useEffect(() => {
    try {
      const kept = localStorage.getItem(FOLD_KEY + section.title);
      if (kept !== null) setOpen(kept === '1');
    } catch {
      /* private mode: as it starts */
    }
  }, [section.title]);
  return (
    <section>
      <button
        type="button"
        aria-expanded={open}
        className="mb-2 flex w-full items-center gap-1 px-1 text-xs font-semibold uppercase tracking-wide text-ink-muted"
        onClick={() => {
          const next = !open;
          setOpen(next);
          try {
            localStorage.setItem(FOLD_KEY + section.title, next ? '1' : '0');
          } catch {
            /* not remembered */
          }
        }}
      >
        <ChevronRight size={14} className={open ? 'rotate-90 transition-transform' : 'transition-transform'} />
        <span className="flex-1 text-left">{section.title}</span>
        {!open && <span className="font-normal normal-case tracking-normal">{section.items.length}</span>}
      </button>
      {open && <MenuList items={section.items} />}
    </section>
  );
}

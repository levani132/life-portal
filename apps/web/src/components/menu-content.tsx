'use client';
import Link from 'next/link';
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
  BadgeCheck,
} from 'lucide-react';
import { MODULES, type MyPlan, type PortalState } from '@life-portal/shared-types';
import { api } from '../lib/api';
import { todayLocal } from '../lib/local-day';
import { TrialCard } from './trial-card';
import { useAuth } from '../lib/auth-context';
import { revalidate, useApi } from '../lib/hooks';
import { IdentitySwitcher } from './identity-switcher';
import { isTeam, openBugReport } from '../lib/team';
export function MenuContent() {
  const { logout } = useAuth();
  const { data } = useApi<PortalState>('/portal');
  // Spec 053: the gentle reminder that a free week is waiting (three times at most, weeks apart).
  const plan = useApi<MyPlan>(data?.access.nutrition && !data.page ? `/ai/plan?today=${todayLocal()}` : null);
  const requests = useApi<{ count: number; more: boolean }>(
    data?.access.social ? '/social/requests/count' : null,
  );
  const links: { href: string; label: string; icon: typeof Users; badge?: string }[] = [
    ...(data?.access.social
      ? [
          {
            href: '/friends',
            label: 'Friends',
            icon: Users,
            ...(requests.data?.count
              ? { badge: `${requests.data.count}${requests.data.more ? '+' : ''}` }
              : {}),
          },
        ]
      : []),
    ...(data?.access.push && data.access.social
      ? [{ href: '/settings/notifications', label: 'Notifications', icon: Bell }]
      : []),
    { href: '/settings/modules', label: 'Manage modules', icon: Layers },
    {
      href: '/settings/privacy',
      label: 'Privacy and sharing',
      icon: LockKeyhole,
    },
    {
      href: '/setup',
      label: data?.setupCompleted ? 'Revisit setup' : 'Continue setup',
      icon: Sparkles,
    },
    // Spec 053: this month's AI, for people with Food (pages cannot use it).
    ...(data?.access.nutrition && !data.page ? [{ href: '/settings/ai-usage', label: 'AI this month', icon: Sparkles }] : []),
    // LP-90: asking for the verified mark (a person on Plus; pages have the official mark).
    ...(data?.access.social && !data.page ? [{ href: '/settings/verification', label: 'Verification', icon: BadgeCheck }] : []),
    { href: '/settings', label: 'Settings', icon: Settings },
    { href: '/settings/data', label: 'Your data and account', icon: Database },
    ...(data?.access.nutrition
      ? [
          {
            href: '/settings/mcp',
            label: 'AI assistant connections',
            icon: Plug,
          },
        ]
      : []),
    // Spec 049: the team's screens. Moderation and people administration stay the developer's.
    ...(isTeam(data?.cohort) && !data?.page
      ? [
          { href: '/settings/tasks', label: 'Tasks', icon: KanbanSquare },
          ...(data?.cohort !== 'developer'
            ? [
                { href: '/settings/roadmap', label: 'Roadmap', icon: Map },
                { href: '/settings/errors', label: 'Errors', icon: Bug },
                { href: '/settings/sync-health', label: 'Sync health', icon: Flag },
              ]
            : []),
        ]
      : []),
    ...(data?.cohort === 'developer'
      ? [
          { href: '/settings/team-integrations', label: 'Team integrations', icon: GitBranch },
          ...(data.access.nutrition
            ? [
                { href: '/settings/ai', label: 'AI settings', icon: Sparkles },
                { href: '/settings/ai-economics', label: 'AI economics', icon: BarChart3 },
                { href: '/settings/meal-guess', label: 'Meal guess comparison', icon: Sparkles },
              ]
            : []),
          { href: '/settings/access', label: 'Feature access', icon: Flag },
          { href: '/settings/sync-health', label: 'Sync health', icon: Flag },
          { href: '/settings/people', label: 'People', icon: Users },
          { href: '/settings/numbers', label: 'Numbers', icon: BarChart3 },
          { href: '/settings/errors', label: 'Errors', icon: Bug },
          { href: '/settings/themes', label: 'Themes', icon: Palette },
          { href: '/settings/roadmap', label: 'Roadmap', icon: Map },
          ...(data.access.foodPosts &&
          data.access.social &&
          data.access.nutrition
            ? [
                { href: '/settings/reports', label: 'Review queue', icon: Flag },
                { href: '/settings/for-you-metrics', label: 'For You measurement', icon: Flag },
              ]
            : []),
        ]
      : []),
  ];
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
      <IdentitySwitcher />
      {plan.data?.offerTrialNow && (
        <div className="mb-3">
          <TrialCard
            plan={plan.data}
            onStarted={() => void revalidate('/ai/')}
            onDismiss={() => void api.post(`/ai/plan/trial-offer-seen?today=${todayLocal()}`).then(() => revalidate('/ai/'))}
          />
        </div>
      )}
      <div className="card divide-y divide-border">
        {links.map(({ href, label, icon: Icon, badge }) => (
          <Link
            key={href}
            href={href}
            className="flex min-h-16 items-center gap-3 px-5 py-4 hover:bg-surface-raised"
          >
            <Icon size={20} className="text-accent" />
            <span className="flex-1">{label}</span>
            {badge && (
              <span
                className="rounded-full bg-info-solid px-2 py-0.5 text-[11px] font-semibold text-white"
                aria-label={`${badge} pending friend requests`}
              >
                {badge}
              </span>
            )}
            <ChevronRight size={18} className="text-ink-faint" />
          </Link>
        ))}
        {/* Spec 049: the team reports a bug from here too (and by shaking the phone). */}
        {isTeam(data?.cohort) && (
          <button type="button" onClick={() => openBugReport()} className="flex min-h-16 w-full items-center gap-3 px-5 py-4 text-left hover:bg-surface-raised">
            <Bug size={20} className="text-accent" />
            <span className="flex-1">Report a bug</span>
          </button>
        )}
      </div>
      <h2 className="mb-3 mt-8 text-sm font-semibold">Your modules</h2>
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
      <button type="button" className="btn mt-8" onClick={() => void logout()}>
        Sign out
      </button>
    </div>
  );
}

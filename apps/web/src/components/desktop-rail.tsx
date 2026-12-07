'use client';

import clsx from 'clsx';
import { Bell, Camera, Menu, SquarePlus, type LucideIcon } from 'lucide-react';
import Link from 'next/link';
import type { ReactNode } from 'react';
import type { PortalState } from '@life-portal/shared-types';
import { useActivityCount } from './notifications';
import { Wordmark } from './wordmark';

export interface RailItem {
  href: string;
  label: string;
  icon: LucideIcon;
  active: boolean;
  /** A photo instead of the icon (your profile). */
  picture?: ReactNode;
  badge?: number;
}

/**
 * LP-265: the desktop's navigation, a rail down the left edge (`desk:` only: a wide browser
 * window, never the native apps). Icons alone from 1024 px, with their names from 1280 px. The
 * phone's floating tab bar and the header's name and bell step aside for it. Always in the tree,
 * hidden below the desktop width, so the shell keeps one shape on every route.
 */
export function DesktopRail({
  items,
  pathname,
  access,
  createHref,
  canLog,
  plus,
}: {
  items: RailItem[];
  pathname: string;
  access: PortalState['access'];
  createHref: string | null;
  canLog: boolean;
  plus: boolean;
}) {
  const activity = useActivityCount(access);
  return (
    <nav
      aria-label="Main navigation"
      className="fixed inset-y-0 left-0 z-40 hidden w-[76px] flex-col border-r border-border bg-surface px-3 pb-5 pt-7 desk:flex wide:w-[244px]"
      data-nav="none"
    >
      <Link href="/" aria-label="LifePortal, Home" className="mb-8 flex h-10 items-center px-3">
        <span className="hidden wide:block">
          <Wordmark className="text-xl" plus={plus} />
        </span>
        <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-accent-solid text-sm font-bold text-on-accent wide:hidden" aria-hidden>
          L
        </span>
      </Link>
      <ul className="flex flex-1 flex-col gap-1">
        {items.map((item) => (
          <li key={item.href}>
            <RailLink href={item.href} label={item.label} icon={item.icon} active={item.active} picture={item.picture} badge={item.badge} />
          </li>
        ))}
        {activity.available && (
          <li>
            <RailLink href="/activity" label="Activity" icon={Bell} active={pathname === '/activity'} badge={activity.count} />
          </li>
        )}
        {createHref && (
          <li>
            <RailLink href={createHref} label="Create" icon={SquarePlus} active={pathname === createHref} />
          </li>
        )}
        {canLog && (
          <li>
            <RailLink href="/log" label="Log food" icon={Camera} active={pathname === '/log'} />
          </li>
        )}
      </ul>
      <RailLink href="/menu" label="Menu" icon={Menu} active={pathname === '/menu' || pathname.startsWith('/settings')} />
    </nav>
  );
}

function RailLink({ href, label, icon: Icon, active, picture, badge }: { href: string; label: string; icon: LucideIcon; active: boolean; picture?: ReactNode; badge?: number }) {
  return (
    <Link
      href={href}
      title={label}
      aria-current={active ? 'page' : undefined}
      className={clsx(
        'group relative flex h-12 items-center gap-4 rounded-xl px-3 text-[15px] transition-colors hover:bg-ink/5',
        active ? 'font-semibold text-ink' : 'text-ink-muted hover:text-ink',
      )}
    >
      <span className="relative flex h-7 w-7 shrink-0 items-center justify-center transition-transform group-active:scale-90">
        {picture ?? <Icon size={24} strokeWidth={active ? 2.5 : 1.9} aria-hidden />}
        {!!badge && (
          <span className="absolute -right-1.5 -top-1 min-w-[18px] rounded-full bg-danger-solid px-1 text-center text-[10px] font-semibold leading-[18px] text-white">
            {badge > 99 ? '99+' : badge}
          </span>
        )}
      </span>
      <span className="hidden truncate wide:inline">{label}</span>
    </Link>
  );
}

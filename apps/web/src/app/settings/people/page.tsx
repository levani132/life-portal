'use client';

import clsx from 'clsx';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import {
  AI_TIER_LABELS,
  PAGE_LIMIT_DEFAULT,
  PAGE_LIMIT_MAX,
  PAGE_LIMIT_NONE,
  type AdminAccount,
  type AdminAccountsPage,
  type MyPlan,
  type PortalState,
  type VerificationReview,
} from '@life-portal/shared-types';
import { AppShell, PageHeader } from '../../../components/app-shell';
import { OfficialMark } from '../../../components/follow';
import { PageMark } from '../../../components/identity-switcher';
import { AssistantCapsEditor } from '../../../components/page-assistant';
import { ErrorNote, Field, Input, Modal, Spinner } from '../../../components/ui';
import { api } from '../../../lib/api';
import { revalidate, useAction, useApi } from '../../../lib/hooks';
import { todayLocal } from '../../../lib/local-day';

export default function PeoplePage() {
  return (
    <AppShell>
      <People />
    </AppShell>
  );
}

type Kind = 'people' | 'pages';
const PAGE_SIZE = 30;

/**
 * People, developer only (spec 040): find an account or a page; set how many pages a person may
 * create; suspend or restore; mark a page official. A person's email and how they sign in show here
 * (owner, 2026-11-29), and a temporary password can be set on their request; nothing they keep.
 */
function People() {
  const portal = useApi<PortalState>('/portal');
  const allowed = portal.data?.cohort === 'developer';
  const [kind, setKind] = useState<Kind>('people');
  const [typed, setTyped] = useState('');
  const [q, setQ] = useState('');
  const [skip, setSkip] = useState(0);
  // Search once typing pauses, from the first page.
  useEffect(() => {
    const timer = setTimeout(() => {
      setQ(typed.trim());
      setSkip(0);
    }, 300);
    return () => clearTimeout(timer);
  }, [typed]);
  const list = useApi<AdminAccountsPage>(allowed ? `/people-admin?kind=${kind}&skip=${skip}${q ? `&q=${encodeURIComponent(q)}` : ''}` : null);
  const action = useAction();
  const act = (fn: () => Promise<unknown>) =>
    action.run(
      async () => {
        await fn();
        await Promise.all([revalidate('/people-admin'), revalidate('/auth/accounts'), revalidate('/pages')]);
      },
      { revalidate: false },
    );

  if (!portal.data) return <Spinner />;
  if (!allowed) return <ErrorNote message="People is for the developer." />;
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader title="People" subtitle="Accounts and pages: page limits, suspension and the official mark." />
      <div className="mb-3 flex gap-2" role="group" aria-label="Show">
        {(['people', 'pages'] as const).map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={kind === value}
            onClick={() => {
              setKind(value);
              setSkip(0);
            }}
            className={clsx(
              'rounded-full border px-3 py-1.5 text-sm font-medium',
              kind === value ? 'border-transparent bg-accent-solid text-on-accent' : 'border-border text-ink-muted',
            )}
          >
            {value === 'people' ? 'People' : 'Pages'}
          </button>
        ))}
      </div>
      <VerificationRequests />
      <div className="mb-3">
        <AssistantCapsEditor />
      </div>
      <Input
        type="search"
        aria-label="Search by name or username"
        placeholder="Search by name or @username"
        value={typed}
        onChange={(event) => setTyped(event.target.value)}
      />
      <div className="mt-4 space-y-3">
        {action.error && <ErrorNote message={action.error} />}
        {list.error ? (
          <ErrorNote message={(list.error as Error).message} />
        ) : !list.data ? (
          <Spinner />
        ) : list.data.accounts.length === 0 ? (
          <p className="text-sm text-ink-muted">Nobody found.</p>
        ) : (
          <ul className="card divide-y divide-border">
            {list.data.accounts.map((account) => (
              <Row key={account.id} account={account} pending={action.pending} act={act} />
            ))}
          </ul>
        )}
        <div className="flex justify-between">
          {skip > 0 ? (
            <button type="button" className="btn-ghost" onClick={() => setSkip(Math.max(0, skip - PAGE_SIZE))}>
              Newer
            </button>
          ) : (
            <span />
          )}
          {list.data?.hasMore && (
            <button type="button" className="btn-ghost" onClick={() => setSkip(skip + PAGE_SIZE)}>
              Older
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/**
 * LP-90: people asking for the verified mark. The owner opens each link, checks that it names
 * this account or links back to it, and approves or declines with a reason the person will read.
 */
function VerificationRequests() {
  const requests = useApi<VerificationReview[]>('/verification/admin');
  const action = useAction();
  const [reasons, setReasons] = useState<Record<string, string>>({});
  if (!requests.data?.length) return null;
  const decide = (userId: string, approve: boolean) =>
    void action.run(() => api.put(`/verification/admin/${userId}`, { approve, ...(approve || !reasons[userId]?.trim() ? {} : { reason: reasons[userId]!.trim() }) }).then(() => revalidate('/verification')), {
      revalidate: false,
    });
  return (
    <section className="card mb-3 space-y-3 p-4" aria-label="Verification requests">
      <h2 className="font-semibold">Verification requests ({requests.data.length})</h2>
      {action.error && <ErrorNote message={action.error} />}
      <ul className="space-y-4">
        {requests.data.map((request) => (
          <li key={request.userId} className="space-y-2 border-t border-border pt-3 first:border-t-0 first:pt-0">
            <p className="text-sm">
              <Link href={`/people/${request.userId}`} className="font-semibold hover:text-accent-hover">
                {request.displayName || 'No profile'}
              </Link>{' '}
              <span className="text-ink-faint">@{request.username}</span>
            </p>
            <p className="text-sm text-ink-muted">
              Asks to be verified as <span className="font-semibold text-ink">{request.name}</span>
            </p>
            <ul className="space-y-1 text-sm">
              {request.links.map((link) => (
                <li key={link} className="break-all">
                  <a href={link} target="_blank" rel="noopener noreferrer nofollow" className="text-accent underline">
                    {link}
                  </a>
                </li>
              ))}
            </ul>
            {request.note && <p className="whitespace-pre-wrap text-sm text-ink-muted">{request.note}</p>}
            <Input
              aria-label="Reason, if declining"
              placeholder="Reason, if declining (the person reads it)"
              maxLength={300}
              value={reasons[request.userId] ?? ''}
              onChange={(event) => setReasons({ ...reasons, [request.userId]: event.target.value })}
            />
            <div className="flex gap-2">
              <button type="button" className="btn-primary" disabled={action.pending} onClick={() => decide(request.userId, true)}>
                Approve
              </button>
              <button type="button" className="btn-danger" disabled={action.pending} onClick={() => decide(request.userId, false)}>
                Decline
              </button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Row({ account, pending, act }: { account: AdminAccount; pending: boolean; act: (fn: () => Promise<unknown>) => Promise<boolean> }) {
  const page = account.kind === 'page';
  return (
    <li className="space-y-2 px-4 py-3 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="flex flex-wrap items-center gap-1.5">
            <Link href={`/people/${account.id}`} className="font-medium hover:text-accent-hover">
              {account.name}
            </Link>
            {account.official && <OfficialMark />}
            {page && <PageMark />}
            {account.developer && <span className="text-xs text-ink-faint">you</span>}
            {account.suspended && <span className="text-xs font-semibold text-danger">Suspended</span>}
          </p>
          <p className="text-xs text-ink-faint">
            {account.username ? `@${account.username}` : 'No profile yet'}
            {page
              ? ` · ${account.followerCount ?? 0} followers · run by ${(account.managers ?? []).join(', ') || 'nobody'}${account.aiManaged ? ' · AI' : ''}`
              : ` · ${account.pagesCreated ?? 0} pages created`}
          </p>
          {/* For the developer alone (owner, 2026-11-29): the address they sign in with, and how. */}
          {!page && account.email && (
            <p className="text-xs text-ink-muted">
              <span className="select-all break-all">{account.email}</span>
              {' · '}
              {account.signIn?.length ? account.signIn.map((way) => (way === 'google' ? 'Google' : 'password')).join(' and ') : 'no sign-in'}
            </p>
          )}
        </div>
        {!account.developer && !page && <SetPassword account={account} />}
        {!account.developer && (
          <button
            type="button"
            className={account.suspended ? 'btn-ghost' : 'btn-danger'}
            disabled={pending}
            onClick={() => {
              if (account.suspended) return void act(() => api.post(`/auth/accounts/${account.id}/unsuspend`));
              const reason = window.prompt(`Suspend ${account.name}? ${page ? 'Nobody can use the app as this page' : 'They are signed out and cannot sign in'}, and what was posted is hidden. Reason (optional):`);
              if (reason !== null) void act(() => api.post(`/auth/accounts/${account.id}/suspend`, { reason }));
            }}
          >
            {account.suspended ? 'Restore' : 'Suspend'}
          </button>
        )}
      </div>
      {page ? (
        <label className="flex items-center gap-2 text-xs text-ink-muted">
          <input
            type="checkbox"
            className="h-5 w-5 shrink-0 accent-[rgb(var(--accent))]"
            checked={!!account.official}
            disabled={pending}
            onChange={(event) => void act(() => api.put(`/pages/${account.id}/official`, { official: event.target.checked }))}
          />
          Official LifePortal page
        </label>
      ) : account.developer ? (
        <>
          <p className="text-xs text-ink-faint">No page limit.</p>
          {/* The developer can give themselves Plus too, to use and test it (owner, 2026-12-01). */}
          <PlusGift personId={account.id} />
        </>
      ) : (
        <>
          <PageLimit account={account} pending={pending} act={act} />
          <AssistantCapsEditor personId={account.id} current={account.assistantCaps} />
          <PlusGift personId={account.id} />
        </>
      )}
    </li>
  );
}

const describe = (limit: number | undefined) =>
  limit === undefined ? `Default (${PAGE_LIMIT_DEFAULT})` : limit === PAGE_LIMIT_NONE ? 'No limit' : String(limit);

/** How many pages this person may create: the default, a number of your choosing, or no limit. */
function PageLimit({ account, pending, act }: { account: AdminAccount; pending: boolean; act: (fn: () => Promise<unknown>) => Promise<boolean> }) {
  const [custom, setCustom] = useState('');
  const set = (limit: number | null) => act(() => api.put(`/people-admin/${account.id}/page-limit`, { limit }));
  const number = Number(custom);
  const valid = custom !== '' && Number.isInteger(number) && number >= 0 && number <= PAGE_LIMIT_MAX;
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
      <span>
        Page limit: <span className="font-semibold text-ink">{describe(account.pageLimit)}</span>
      </span>
      {account.pageLimit !== undefined && (
        <button type="button" className="btn-ghost" disabled={pending} onClick={() => void set(null)}>
          Default
        </button>
      )}
      {account.pageLimit !== PAGE_LIMIT_NONE && (
        <button type="button" className="btn-ghost" disabled={pending} onClick={() => void set(PAGE_LIMIT_NONE)}>
          No limit
        </button>
      )}
      <Input
        inputMode="numeric"
        aria-label={`Page limit for ${account.name}`}
        placeholder="Number"
        className="w-24"
        value={custom}
        onChange={(event) => setCustom(event.target.value.replace(/\D/g, ''))}
      />
      <button
        type="button"
        className="btn-ghost"
        disabled={pending || !valid}
        onClick={() => void set(number).then((ok) => ok && setCustom(''))}
      >
        Set
      </button>
    </div>
  );
}

/**
 * Sets a temporary password on the person's request (owner, 2026-11-29). The usual rules apply (at
 * least 10 characters); they are signed out everywhere, emailed, and it is in their security log.
 */
function SetPassword({ account }: { account: AdminAccount }) {
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState('');
  const [done, setDone] = useState(false);
  const action = useAction();
  return (
    <>
      <button type="button" className="btn-ghost" onClick={() => { setOpen(true); setDone(false); }}>
        Set password
      </button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title={`Set a password for ${account.name}`}
        submitLabel={done ? 'Close' : 'Set password'}
        pending={action.pending}
        error={action.error}
        onSubmit={() => {
          if (done) return setOpen(false);
          void action.run(async () => {
            await api.post(`/auth/accounts/${account.id}/password`, { password });
            setPassword('');
            setDone(true);
          }, { revalidate: false });
        }}
      >
        {done ? (
          <p className="text-sm">Done. {account.name} is signed out everywhere and has been emailed. Ask them to change it after signing in.</p>
        ) : (
          <>
            <p className="text-sm text-ink-muted">
              Only when they asked. They are signed out on every device and emailed, and it is recorded in their security log.
            </p>
            <Field label="Temporary password" hint="At least 10 characters and not a common one (Password123 is refused), e.g. Temporary-2026.">
              <Input value={password} onChange={(event) => setPassword(event.target.value)} autoComplete="off" required minLength={10} />
            </Field>
          </>
        )}
      </Modal>
    </>
  );
}

/**
 * Spec 053 (LP-68): Plus given by the developer (a friend, a tester). Only a gift can be taken back
 * here; a trial or a paid plan is the person's own.
 */
function PlusGift({ personId }: { personId: string }) {
  const plan = useApi<MyPlan>(`/ai/admin/plus/${personId}?today=${todayLocal()}`);
  const [pending, setPending] = useState(false);
  if (!plan.data) return null;
  const gifted = plan.data.source === 'comp';
  const other = plan.data.tier !== 'free' && !gifted;
  return (
    <label className="flex items-center gap-2 text-xs text-ink-muted">
      <input
        type="checkbox"
        className="h-5 w-5 shrink-0 accent-[rgb(var(--accent))]"
        checked={plan.data.tier !== 'free'}
        disabled={pending || other}
        onChange={(event) => {
          setPending(true);
          void api
            .put<MyPlan>(`/ai/admin/plus/${personId}`, { plus: event.target.checked })
            .then((next) => plan.mutate(next, false))
            .finally(() => setPending(false));
        }}
      />
      {other ? `${AI_TIER_LABELS[plan.data.tier]} (${plan.data.source === 'trial' ? 'their free week' : plan.data.source === 'creator' ? 'creator: Menu → Creators' : 'paid'})` : 'Plus, given by you'}
    </label>
  );
}

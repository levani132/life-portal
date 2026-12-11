'use client';

import Link from 'next/link';
import { BadgeDollarSign, Megaphone, Sparkles, type LucideIcon } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import {
  CREATOR_HANDLE_MAX,
  CREATOR_NAME_MAX,
  CREATOR_NOTE_MAX,
  CREATOR_TRYBE_NAME_MAX,
  type CreatorHandles,
  type MyCreatorApplication,
} from '@life-portal/shared-types';
import { LandingFooter, PublicHeader } from '../../components/landing';
import { CreatorChecklist } from '../../components/creator-checklist';
import { SignupForm } from '../../components/signup-form';
import { ErrorNote, Field, Input, Textarea } from '../../components/ui';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth-context';
import { APP_WORDMARK } from '../../lib/brand';
import { TRYBE } from '../../lib/trybe';
import { useAction, useApi } from '../../lib/hooks';

/**
 * LP-279 (spec 063): the creator program's page. Anyone reads what it is; a signed-in person
 * applies once and sees the answer here. Visiting or applying turns nothing on: the developer
 * approves by hand (Menu → Creators). No tracking script runs here (it is not a consent page).
 */
const GETS: { icon: LucideIcon; title: string; text: string }[] = [
  {
    icon: Sparkles,
    title: 'Free Plus while you are a creator',
    text: 'The AI coach, a meal photo for every meal and everything else in Plus, free for as long as you are a LifePortal creator.',
  },
  {
    icon: BadgeDollarSign,
    title: 'Commission through Trybe',
    text: 'You earn a commission on the Plus subscriptions of the people you bring. Payouts go through Trybe, which is free for creators.',
  },
  {
    icon: Megaphone,
    title: 'Something real to show',
    text: 'Log a meal from a photo, follow a training plan set by set, ask the coach about your week. Film what you actually use.',
  },
];

const STEPS: { title: string; text: ReactNode }[] = [
  { title: 'Apply here', text: 'Tell us who you are and where you post. We read every application ourselves.' },
  {
    title: 'Join our program on Trybe',
    text: (
      <>
        Not on Trybe yet? Creating a creator account is free.{' '}
        <a href={TRYBE.programUrl} target="_blank" rel="noopener noreferrer" className="font-medium text-accent underline">
          Our program on Trybe
        </a>
      </>
    ),
  },
  { title: 'Submit a video in Trybe', text: 'It doesn’t have to be posted publicly. Once Trybe approves it, you get your link.' },
  { title: 'Paste your link here, then share it', text: 'Pasting it links your account, so your results show here. Each sign-up through your link counts for you.' },
];

const NETWORKS: { key: keyof CreatorHandles; label: string }[] = [
  { key: 'instagram', label: 'Instagram' },
  { key: 'tiktok', label: 'TikTok' },
  { key: 'youtube', label: 'YouTube' },
];

const longDate = (day: string) => new Date(`${day.slice(0, 10)}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' });

export function CreatorsView() {
  const { user, loading } = useAuth();
  return (
    <div className="mx-auto flex min-h-screen max-w-5xl flex-col px-4 pt-[var(--top-chrome)]">
      <PublicHeader create={!user} actions={!user} />
      <main className="grid flex-1 content-start gap-8 pb-10 pt-4 desk:grid-cols-[minmax(0,1fr)_24rem] desk:gap-x-12 desk:pt-12">
        <section aria-labelledby="creators-title" className="desk:col-start-1">
          <h1 id="creators-title" className="text-[2rem] font-bold leading-[1.05] tracking-tight desk:text-5xl">
            Create for {APP_WORDMARK}
          </h1>
          <p className="mt-3 max-w-md text-base text-ink-muted">
            {APP_WORDMARK} keeps food, training and progress in one place, with an AI coach that answers from your own data. If you
            make videos about eating well and training, we would like to work with you.
          </p>
        </section>

        <section aria-label="Apply" className="desk:col-start-2 desk:row-span-3 desk:row-start-1">
          {loading ? <div className="card h-64 p-5" aria-busy="true" /> : user ? <Application defaultName={user.name} /> : <SignedOut />}
        </section>

        <section aria-labelledby="creators-gets" className="desk:col-start-1">
          <h2 id="creators-gets" className="text-lg font-semibold tracking-tight">
            What you get
          </h2>
          <ul className="mt-3 space-y-3">
            {GETS.map((item) => (
              <li key={item.title} className="flex items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent-solid/15 text-accent">
                  <item.icon size={18} aria-hidden />
                </span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold">{item.title}</span>
                  <span className="block text-sm text-ink-muted">{item.text}</span>
                </span>
              </li>
            ))}
          </ul>
        </section>

        <section aria-labelledby="creators-how" className="desk:col-start-1">
          <h2 id="creators-how" className="text-lg font-semibold tracking-tight">
            How it works
          </h2>
          <ol className="mt-3 space-y-3">
            {STEPS.map((step, index) => (
              <li key={step.title} className="flex items-start gap-3">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent-solid text-sm font-semibold text-on-accent">{index + 1}</span>
                <span className="min-w-0">
                  <span className="block text-sm font-semibold">{step.title}</span>
                  <span className="block text-sm text-ink-muted">{step.text}</span>
                </span>
              </li>
            ))}
          </ol>
          <p className="mt-4 text-xs text-ink-faint">
            Applying turns nothing on by itself. Once we approve you, Plus turns on in your account and stays on while you are a
            creator. Commission is paid by Trybe under its own terms. What we keep about your application is in the{' '}
            <Link href="/privacy" className="underline">
              privacy policy
            </Link>
            .
          </p>
        </section>
      </main>
      <LandingFooter />
    </div>
  );
}

function SignedOut() {
  return (
    <div className="space-y-4">
      <div className="card space-y-3 p-5">
        <h2 className="text-lg font-semibold tracking-tight">Sign in or create an account to apply</h2>
        <p className="text-sm text-ink-muted">Your application belongs to your {APP_WORDMARK} account: that is where Plus turns on.</p>
        <Link href="/login?next=/creators" className="btn-ghost w-full font-semibold text-ink">
          I have an account: sign in
        </Link>
      </div>
      <SignupForm heading="h2" title="Create your free account" intro="Then come back here to apply." to="/creators" returnTo="/creators" />
    </div>
  );
}

function Application({ defaultName }: { defaultName: string }) {
  const mine = useApi<MyCreatorApplication>('/creators/me');
  if (mine.error) return <ErrorNote message="Your application could not be loaded." />;
  if (!mine.data) return <div className="card h-64 p-5" aria-busy="true" />;
  if (mine.data.status === 'none') return <ApplyForm defaultName={defaultName} onSent={(next) => void mine.mutate(next, false)} />;
  return <Status application={mine.data} onChange={(next) => void mine.mutate(next, false)} />;
}

function ApplyForm({ defaultName, onSent }: { defaultName: string; onSent: (next: MyCreatorApplication) => void }) {
  const [name, setName] = useState(defaultName);
  const [handles, setHandles] = useState<CreatorHandles>({});
  const [trybeName, setTrybeName] = useState('');
  const [note, setNote] = useState('');
  const [missing, setMissing] = useState(false);
  const action = useAction();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const filled = NETWORKS.some(({ key }) => handles[key]?.replace(/@/g, '').trim());
    setMissing(!filled);
    if (!filled) return;
    void action.run(async () => {
      onSent(await api.post<MyCreatorApplication>('/creators/me', { name, handles, ...(trybeName.trim() ? { trybeName } : {}), ...(note.trim() ? { note } : {}) }));
    }, { revalidate: false });
  };
  return (
    <form onSubmit={submit} className="card space-y-3 p-5">
      <h2 className="text-lg font-semibold tracking-tight">Apply</h2>
      <Field label="Your name">
        <Input required minLength={2} maxLength={CREATOR_NAME_MAX} autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} />
      </Field>
      <fieldset className="space-y-3">
        <legend className="label">Where you post (at least one)</legend>
        {NETWORKS.map(({ key, label }) => (
          <Field key={key} label={label}>
            <Input
              maxLength={CREATOR_HANDLE_MAX}
              placeholder="@handle"
              autoCapitalize="none"
              autoCorrect="off"
              value={handles[key] ?? ''}
              onChange={(event) => setHandles((current) => ({ ...current, [key]: event.target.value }))}
            />
          </Field>
        ))}
        {missing && <p className="text-xs text-danger">Give at least one of your Instagram, TikTok or YouTube handles.</p>}
      </fieldset>
      <Field label="Your name or email on Trybe (optional)" hint="If you are already on Trybe, so we can find you in our program there.">
        <Input maxLength={CREATOR_TRYBE_NAME_MAX} autoCapitalize="none" value={trybeName} onChange={(event) => setTrybeName(event.target.value)} />
      </Field>
      <Field label="A short note (optional)" hint="What you make, and who watches it.">
        <Textarea maxLength={CREATOR_NOTE_MAX} value={note} onChange={(event) => setNote(event.target.value)} />
      </Field>
      {action.error && <ErrorNote message={action.error} />}
      <button type="submit" className="btn-primary w-full" disabled={action.pending}>
        {action.pending ? 'Sending…' : 'Send my application'}
      </button>
      <p className="text-[11px] text-ink-faint">One application per account. We answer here and with a notification.</p>
    </form>
  );
}

function Status({ application, onChange }: { application: MyCreatorApplication; onChange: (next: MyCreatorApplication) => void }) {
  const handles = NETWORKS.flatMap(({ key, label }) => (application.handles?.[key] ? [`${label} @${application.handles[key]}`] : []));
  return (
    <div className="card space-y-3 p-5" role="status">
      {application.status === 'pending' && (
        <>
          <h2 className="text-lg font-semibold tracking-tight">Your application is waiting</h2>
          <p className="text-sm text-ink-muted">We read every application ourselves and will let you know here and with a notification.</p>
          <CreatorChecklist application={application} onChange={onChange} />
        </>
      )}
      {application.status === 'approved' && (
        <>
          <h2 className="text-lg font-semibold tracking-tight">You&rsquo;re a {APP_WORDMARK} creator</h2>
          <p className="text-sm text-ink-muted">
            Plus is on{application.plusUntil ? ` until ${longDate(application.plusUntil)}` : ' while you are a creator'}. Share each video&rsquo;s link from{' '}
            <Link href="/settings/creator" className="underline">
              Menu → Creator
            </Link>{' '}
            so each sign-up counts for you.
          </p>
          <CreatorChecklist application={application} onChange={onChange} />
          <a href="/settings/ai-usage" className="btn w-full">
            See your Plus
          </a>
        </>
      )}
      {application.status === 'declined' && (
        <>
          <h2 className="text-lg font-semibold tracking-tight">Not this time</h2>
          <p className="text-sm text-ink-muted">Thank you for applying. We can&rsquo;t take your application into the program for now.</p>
        </>
      )}
      {application.status === 'revoked' && (
        <>
          <h2 className="text-lg font-semibold tracking-tight">Your creator Plus has ended</h2>
          <p className="text-sm text-ink-muted">Thank you for being part of the program.</p>
        </>
      )}
      {application.reason && <p className="rounded-xl bg-ink/5 px-3 py-2 text-sm">{application.reason}</p>}
      <div className="space-y-1 border-t border-border pt-3 text-xs text-ink-faint">
        {application.appliedAt && <div>Applied on {longDate(application.appliedAt)}</div>}
        {handles.length > 0 && <div className="break-words">{handles.join(' · ')}</div>}
        {application.trybeName && <div className="break-words">On Trybe as {application.trybeName}</div>}
      </div>
    </div>
  );
}

'use client';

import Link from 'next/link';
import { useState } from 'react';
import { VERIFICATION_LINKS_MAX, VERIFICATION_NAME_MAX, VERIFICATION_NOTE_MAX, type MyVerification } from '@life-portal/shared-types';
import { AppShell, PageHeader } from '../../../components/app-shell';
import { VerifiedMark } from '../../../components/follow';
import { ErrorNote, Field, Input, Spinner, Textarea } from '../../../components/ui';
import { api } from '../../../lib/api';
import { revalidate, useAction, useApi } from '../../../lib/hooks';
import { todayLocal } from '../../../lib/local-day';

export default function VerificationPage() {
  return (
    <AppShell>
      <Verification />
    </AppShell>
  );
}

/**
 * LP-90: asking for the verified mark. A person on Plus gives the name they are known by and up
 * to three links that show this account is theirs; the owner reviews by hand. No document is
 * asked for, and what is sent here is seen only by the reviewer.
 */
function Verification() {
  const path = `/verification?today=${todayLocal()}`;
  const mine = useApi<MyVerification>(path);
  const action = useAction();
  const [name, setName] = useState('');
  const [links, setLinks] = useState<string[]>(['']);
  const [note, setNote] = useState('');
  if (mine.error) return <ErrorNote message="Verification could not be loaded." />;
  if (!mine.data) return <Spinner />;
  const data = mine.data;
  const done = () => revalidate('/verification');
  const filled = links.map((link) => link.trim()).filter(Boolean);
  const valid = name.trim().length >= 2 && filled.length > 0 && filled.every((link) => /^https:\/\/\S+\.\S+/.test(link));
  const canAsk = data.status === 'none' || data.status === 'declined' || data.status === 'lapsed';

  return (
    <div className="mx-auto max-w-xl space-y-5">
      <PageHeader title="Verification" />
      <section className="card space-y-2 p-5">
        <p className="flex items-center gap-1.5 font-semibold">
          <VerifiedMark /> The verified mark
        </p>
        <p className="text-sm text-ink-muted">
          It appears beside your name on your profile and your posts, and tells people this account really is who it says. It is part of Plus:
          it shows while you are on Plus, and it is removed if you change your display name, because it vouches for that name.
        </p>
      </section>

      {data.status === 'pending' && (
        <section className="card space-y-2 p-5">
          <h2 className="font-semibold">Waiting for review</h2>
          <p className="text-sm text-ink-muted">We check each request by hand, so it can take a few days. You asked as “{data.name}”.</p>
          <Withdraw label="Withdraw the request" pending={action.pending} onClick={() => void action.run(() => api.delete(path).then(done), { revalidate: false })} />
        </section>
      )}

      {data.status === 'approved' && (
        <section className="card space-y-2 p-5">
          <h2 className="font-semibold">You are verified</h2>
          <p className="text-sm text-ink-muted">
            {data.plus ? `Verified as “${data.name}”. The mark is showing.` : `Verified as “${data.name}”, but the mark is hidden while you are not on Plus.`}
          </p>
          {!data.plus && (
            <Link href="/settings/ai-usage" className="btn">
              See Plus
            </Link>
          )}
          <Withdraw label="Remove my verification" pending={action.pending} onClick={() => void action.run(() => api.delete(path).then(done), { revalidate: false })} />
        </section>
      )}

      {data.status === 'declined' && (
        <p className="card p-5 text-sm text-ink-muted">Your last request was declined{data.reason ? `: ${data.reason}` : '.'} You can ask again below.</p>
      )}
      {data.status === 'lapsed' && (
        <p className="card p-5 text-sm text-ink-muted">Your display name changed since you were verified, so the mark was removed. Ask again for the new name below.</p>
      )}

      {canAsk && !data.plus && (
        <section className="card space-y-2 p-5">
          <h2 className="font-semibold">Verification is part of Plus</h2>
          <p className="text-sm text-ink-muted">Get Plus first, then come back here to ask.</p>
          <Link href="/settings/ai-usage" className="btn-primary">
            See Plus
          </Link>
        </section>
      )}

      {canAsk && data.plus && (
        <section className="card space-y-4 p-5">
          <h2 className="font-semibold">Ask to be verified</h2>
          <Field label="The name you are known by">
            <Input value={name} maxLength={VERIFICATION_NAME_MAX} onChange={(event) => setName(event.target.value)} placeholder="Your name, or your brand" />
          </Field>
          <div className="space-y-2">
            <p className="text-sm text-ink-muted">
              Links that show this account is yours: your site, or a public profile elsewhere, that names your LifePortal account or links to it.
            </p>
            {links.map((link, index) => (
              <Input
                key={index}
                value={link}
                inputMode="url"
                aria-label={`Link ${index + 1}`}
                maxLength={300}
                placeholder="https://"
                onChange={(event) => setLinks(links.map((each, at) => (at === index ? event.target.value : each)))}
              />
            ))}
            {links.length < VERIFICATION_LINKS_MAX && (
              <button type="button" className="text-sm text-accent underline" onClick={() => setLinks([...links, ''])}>
                Add another link
              </button>
            )}
          </div>
          <Field label="Anything that helps us check (optional)">
            <Textarea value={note} maxLength={VERIFICATION_NOTE_MAX} rows={3} onChange={(event) => setNote(event.target.value)} />
          </Field>
          {action.error && <ErrorNote message={action.error} />}
          <button
            type="button"
            className="btn-primary"
            disabled={!valid || action.pending}
            onClick={() =>
              void action.run(() => api.post(path, { name: name.trim(), links: filled, ...(note.trim() ? { note: note.trim() } : {}) }).then(done), { revalidate: false })
            }
          >
            {action.pending ? 'Sending…' : 'Send for review'}
          </button>
          <p className="text-[11px] text-ink-faint">Only the reviewer sees what you send here. No identity document is asked for.</p>
        </section>
      )}
    </div>
  );
}

function Withdraw({ label, pending, onClick }: { label: string; pending: boolean; onClick: () => void }) {
  return (
    <button type="button" className="btn-ghost" disabled={pending} onClick={onClick}>
      {label}
    </button>
  );
}

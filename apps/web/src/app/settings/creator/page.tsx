'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { TRYBE_CREDIT_DAYS, type CreatorMoney, type MyCreatorApplication, type MyCreatorBioLink, type MyCreatorCounts, type MyCreatorStats } from '@life-portal/shared-types';
import { AppShell } from '../../../components/app-shell';
import { CreatorVideoSummary } from '../../../components/creator-video';
import { CreatorVideoViewer, type ViewerVideo } from '../../../components/creator-video-viewer';
import { CreatorChecklist, SHARE_HINT, ShareLink, ShareLinks } from '../../../components/creator-checklist';
import { PageHeader } from '../../../components/page-header';
import { Field, Input, Modal, Spinner } from '../../../components/ui';
import { api } from '../../../lib/api';
import { useAction, useApi } from '../../../lib/hooks';
import { todayLocal } from '../../../lib/local-day';

/**
 * LP-343: Menu → Creator, for an approved creator. Their videos from link visit to paying, the
 * bonuses we send through Trybe and what Trybe paid them itself. Counts and amounts only: the API
 * never says who signed up or paid.
 */
export default function CreatorPage() {
  return (
    <AppShell>
      <Creator />
    </AppShell>
  );
}

const CONTACT = 'creators@lifeportal.one';

function money(cents: number, currency: string): string {
  try {
    const format = new Intl.NumberFormat(undefined, { style: 'currency', currency });
    const digits = format.resolvedOptions().maximumFractionDigits ?? 2;
    return format.format(cents / 10 ** digits);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency}`;
  }
}
const moneyList = (list: CreatorMoney[]) => (list.length ? list.map((item) => money(item.cents, item.currency)).join(' + ') : money(0, 'USD'));
const count = (value: number) => value.toLocaleString();
const shortDate = (value: string) => new Date(`${value.slice(0, 10)}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

function Creator() {
  const stats = useApi<MyCreatorStats>(`/creators/me/stats?today=${todayLocal()}`, { revalidateOnFocus: true });
  const data = stats.data;
  const { mutate } = stats;
  const refresh = useCallback(() => void mutate(), [mutate]);
  return (
    <div className="mx-auto max-w-2xl space-y-6 desk:max-w-5xl">
      <PageHeader title="Creator" />
      {stats.error ? (
        <div className="card space-y-2 p-5 text-sm">
          <p>This page is for approved LifePortal creators.</p>
          <Link href="/creators" className="text-accent hover:underline">
            About the creator program
          </Link>
        </div>
      ) : !data ? (
        <Spinner label="Counting…" />
      ) : !data.linked ? (
        <NotLinked onLinked={refresh} />
      ) : (
        <Linked data={data} onChanged={refresh} />
      )}
      <HowItWorks rateBp={data && data.linked ? data.rateBp : 2000} />
      <p className="text-sm text-ink-muted">
        Questions about your numbers or a payment? Write to{' '}
        <a href={`mailto:${CONTACT}`} className="text-accent hover:underline">
          {CONTACT}
        </a>
        .
      </p>
    </div>
  );
}

/** LP-344: until their Trybe creator is linked, the steps to get there, with the link field. */
function NotLinked({ onLinked }: { onLinked: () => void }) {
  const mine = useApi<MyCreatorApplication>('/creators/me');
  // LP-349: reading `/creators/me` may link them automatically: then load the numbers.
  const linkedNow = mine.data?.trybeLink === 'linked';
  useEffect(() => {
    if (linkedNow) onLinked();
  }, [linkedNow, onLinked]);
  return (
    <div className="card space-y-3 p-5 text-sm">
      <p>Your numbers appear here once your account is linked to your Trybe creator.</p>
      {mine.data ? (
        <CreatorChecklist
          application={mine.data}
          onChange={(next) => void mine.mutate(next, false)}
        />
      ) : (
        !mine.error && <Spinner />
      )}
    </div>
  );
}

function Linked({ data, onChanged }: { data: Extract<MyCreatorStats, { linked: true }>; onChanged: () => void }) {
  // LP-358: the viewer, opened on one video and moving through the list in its order.
  const [viewing, setViewing] = useState<number | null>(null);
  const viewerVideos: ViewerVideo[] = data.videos.map((video, index) => ({
    ...video,
    key: video.code ?? `waiting-${index}`,
    ...(video.code ? { mediaPath: `/creators/me/videos/${encodeURIComponent(video.code)}/media` } : {}),
  }));
  return (
    <>
      {viewing !== null && <CreatorVideoViewer videos={viewerVideos} start={viewing} onClose={() => setViewing(null)} />}
      {data.bioLink && <BioLink link={data.bioLink} onChanged={onChanged} />}
      <section aria-labelledby="totals-title" className="space-y-2">
        <h2 id="totals-title" className="text-lg font-semibold tracking-tight">
          All your videos
        </h2>
        <Funnel counts={data.totals} large />
      </section>

      <div className="space-y-6 desk:grid desk:grid-cols-2 desk:gap-6 desk:space-y-0">
        <section aria-labelledby="videos-title" className="space-y-2">
          <h2 id="videos-title" className="text-lg font-semibold tracking-tight">
            Your videos
          </h2>
          {data.videos.some((video) => video.shareUrl) && <p className="text-sm text-ink-muted">{SHARE_HINT}</p>}
          {data.unavailable && <p className="text-sm text-warning">Trybe could not be reached, so your videos cannot be listed right now. Try again later.</p>}
          {data.partial && <p className="text-sm text-warning">Not every video could be read from Trybe just now: some may be missing.</p>}
          {!data.videos.length ? (
            !data.unavailable && <p className="text-sm text-ink-muted">No videos on Trybe yet. Once you post one with your link, it shows here.</p>
          ) : (
            <ul className="card divide-y divide-border">
              {data.videos.map((video, index) => (
                <li key={video.code ?? `waiting-${index}`} className="px-4 py-3">
                  <CreatorVideoSummary
                    video={video}
                    onOpen={() => setViewing(index)}
                    below={
                      <>
                        {video.code && <Funnel counts={video.counts} />}
                        <ShareLinks videos={[video]} hint={false} />
                      </>
                    }
                  >
                    {video.videoUrl && (
                      <a href={video.videoUrl} target="_blank" rel="noopener noreferrer" className="inline-block text-sm text-accent hover:underline">
                        Watch
                      </a>
                    )}
                  </CreatorVideoSummary>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-labelledby="money-title" className="space-y-3">
          <h2 id="money-title" className="text-lg font-semibold tracking-tight">
            Money
          </h2>
          <div className="card space-y-1 p-4">
            <p className="text-xs text-ink-faint">This month so far</p>
            <p className="tabular text-xl font-semibold">{moneyList(data.bonuses.owed)}</p>
            {data.bonuses.waiting.length > 0 && <p className="tabular text-sm text-ink-muted">+ {moneyList(data.bonuses.waiting)} once the payments are 14 days old</p>}
            <p className="text-xs text-ink-faint">Sent as a bonus through Trybe once a month.</p>
          </div>
          <div className="card space-y-1 p-4">
            <p className="text-xs text-ink-faint">Paid by Trybe directly</p>
            {data.trybe.unavailable ? (
              <p className="text-sm text-ink-muted">Trybe&rsquo;s figures could not be read just now.</p>
            ) : (
              <>
                <p className="tabular text-xl font-semibold">{money(data.trybe.earningsCents ?? 0, 'USD')}</p>
                <p className="text-xs text-ink-faint">
                  {count(data.trybe.conversions ?? 0)} payment{data.trybe.conversions === 1 ? '' : 's'}
                  {data.trybe.start && data.trybe.end ? `, ${shortDate(data.trybe.start)} – ${shortDate(data.trybe.end)}` : ''}. Shown in your Trybe dashboard too.
                </p>
              </>
            )}
          </div>
          <div className="space-y-1">
            <h3 className="text-sm font-semibold">Bonuses sent</h3>
            {data.bonuses.sent.length ? (
              <ul className="card divide-y divide-border">
                {data.bonuses.sent.map((bonus, index) => (
                  <li key={`${bonus.date}-${bonus.currency}-${index}`} className="flex items-baseline justify-between gap-3 px-4 py-2 text-sm">
                    <span className="tabular text-ink-muted">{shortDate(bonus.date)}</span>
                    <span className="tabular font-medium">{money(bonus.amountCents, bonus.currency)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-ink-muted">No bonus sent yet.</p>
            )}
          </div>
        </section>
      </div>
    </>
  );
}

/**
 * LP-355: the one link for a bio, `lifeportal.one/c/<name>`: it always leads to the creator's newest
 * approved video, so it never goes stale. Its own counts are part of the totals below. The name
 * may be changed once; the old one keeps working for 90 days.
 */
function BioLink({ link, onChanged }: { link: MyCreatorBioLink; onChanged: () => void }) {
  const [editing, setEditing] = useState(false);
  return (
    <section aria-labelledby="bio-title" className="card space-y-3 p-4">
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="bio-title" className="text-lg font-semibold tracking-tight">
          Your bio link
        </h2>
        {link.canChange && (
          <button type="button" className="shrink-0 text-sm font-medium text-accent hover:underline" onClick={() => setEditing(true)}>
            Change name
          </button>
        )}
      </div>
      <p className="text-sm text-ink-muted">Put it in your bio. It always leads to your newest approved video&rsquo;s link, so it never needs changing.</p>
      <ShareLink url={link.url} />
      <Funnel counts={link.counts} />
      {editing && <BioNameDialog current={link.name} onClose={() => setEditing(false)} onSaved={onChanged} />}
    </section>
  );
}

function BioNameDialog({ current, onClose, onSaved }: { current: string; onClose: () => void; onSaved: () => void }) {
  const [name, setName] = useState(current);
  const action = useAction();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    void action.run(() => api.put('/creators/me/bio-name', { name: name.trim().toLowerCase() }), { revalidate: false }).then((ok) => {
      if (!ok) return;
      onSaved();
      onClose();
    });
  };
  return (
    <Modal open onClose={onClose} title="Change your link’s name" onSubmit={submit} submitLabel="Save" pending={action.pending} error={action.error}>
      <p className="text-sm text-ink-muted">You can change it once. Your old link keeps working for 90 days.</p>
      <Field label="lifeportal.one/c/" hint="3 to 30 lowercase letters, digits or _.">
        <Input
          value={name}
          onChange={(event) => setName(event.target.value)}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          minLength={3}
          maxLength={30}
          pattern="[a-z0-9_]{3,30}"
          required
        />
      </Field>
    </Modal>
  );
}

function Funnel({ counts, large }: { counts: MyCreatorCounts; large?: boolean }) {
  const steps: [string, number][] = [
    ['Link visits', counts.visits],
    ['Sign-ups', counts.signups],
    ['Trials', counts.trials],
    ['Paying', counts.paying],
  ];
  return (
    <dl className={`grid grid-cols-4 gap-2 ${large ? '' : 'text-sm'}`}>
      {steps.map(([label, value]) => (
        <div key={label} className={large ? 'card px-3 py-2' : 'rounded-lg bg-ink/5 px-2 py-1'}>
          <dt className="truncate text-[11px] text-ink-faint">{label}</dt>
          <dd className={`tabular font-semibold ${large ? 'text-xl' : ''}`}>{count(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

function HowItWorks({ rateBp }: { rateBp: number }) {
  const rate = `${rateBp / 100}%`;
  return (
    <section aria-labelledby="how-title" className="card space-y-2 p-5 text-sm">
      <h2 id="how-title" className="text-base font-semibold">
        How it works
      </h2>
      <p>
        You earn {rate} of every Plus payment, for 12 months, from people who sign up through your link. A payment within the first {TRYBE_CREDIT_DAYS} days after their click is
        paid to you by Trybe itself; the rest comes as a monthly bonus through Trybe, less refunds.
      </p>
      <p className="text-ink-muted">Numbers are counts and amounts only: we never show who signed up or paid.</p>
    </section>
  );
}

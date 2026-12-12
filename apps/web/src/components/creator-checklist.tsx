'use client';

import Link from 'next/link';
import { Check, ExternalLink } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { CREATOR_SELF_LINK_MAX, type MyCreatorApplication, type MyCreatorStats, type MyCreatorVideo } from '@life-portal/shared-types';
import { api } from '../lib/api';
import { useAction, useApi } from '../lib/hooks';
import { todayLocal } from '../lib/local-day';
import { TRYBE } from '../lib/trybe';
import { ErrorNote, Input } from './ui';

/**
 * LP-344: what a creator does after applying, as a checklist with progress: on `/creators`
 * (pending and approved) and on Menu → Creator until their Trybe creator is linked. Pasting a
 * video's link (or its code) links them right away (`POST /creators/me/trybe`); the server reads
 * the code from it and never opens the link.
 */
export function CreatorChecklist({ application, onChange }: { application: MyCreatorApplication; onChange: (next: MyCreatorApplication) => void }) {
  const approved = application.status === 'approved';
  const linked = application.trybeLink === 'linked';
  const steps: { title: string; done: boolean; body?: ReactNode }[] = [
    {
      title: approved ? 'Application approved' : 'Application sent',
      done: true,
      body: approved ? undefined : <p>We read every application ourselves. You can do the next steps while you wait.</p>,
    },
    {
      title: 'Join our program on Trybe',
      done: linked,
      body: linked ? undefined : (
        <div className="space-y-1">
          <a href={TRYBE.programUrl} target="_blank" rel="noopener noreferrer" className="btn-primary w-full gap-2">
            Join on Trybe
            <ExternalLink size={16} aria-hidden />
          </a>
          <p className="text-center text-xs text-ink-faint">Free for creators. Payouts go through Trybe.</p>
        </div>
      ),
    },
    {
      title: 'Submit your first video in Trybe',
      done: linked,
      body: linked ? undefined : <p>It doesn&rsquo;t have to be posted publicly. Once Trybe approves it and we&rsquo;ve linked you (the next step), your link to share appears in Menu → Creator.</p>,
    },
    {
      title: 'We link you automatically',
      done: linked,
      body: linked ? undefined : (
        <div className="space-y-2">
          <p>
            Use the same name on Trybe as in your application, or add your Instagram or TikTok to your Trybe profile. If we can&rsquo;t match you within a day,
            we&rsquo;ll link you ourselves.
          </p>
          <HaveACode onLinked={onChange} />
        </div>
      ),
    },
    {
      title: linked ? 'Linked to Trybe' : 'Linked',
      done: linked,
      body: linked ? (
        approved ? (
          <div className="space-y-2">
            <LinkedVideos />
            <Link href="/settings/creator" className="font-medium text-accent hover:underline">
              See your results
            </Link>
          </div>
        ) : (
          <p>Your links to share and your numbers appear in Menu → Creator once you&rsquo;re approved.</p>
        )
      ) : (
        <p>Then your videos&rsquo; numbers appear in Menu → Creator.</p>
      ),
    },
  ];
  const done = steps.filter((step) => step.done).length;
  return (
    <section aria-labelledby="creator-steps-title" className="space-y-3">
      <div className="space-y-1.5">
        <div className="flex items-baseline justify-between gap-2">
          <h3 id="creator-steps-title" className="text-sm font-semibold">
            Your next steps
          </h3>
          <span className="tabular shrink-0 text-xs text-ink-faint">
            {done} of {steps.length} done
          </span>
        </div>
        <div className="h-1.5 overflow-hidden rounded-full bg-ink/10" role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={done} aria-label="Steps done">
          <div className="h-full rounded-full bg-accent-solid transition-[width]" style={{ width: `${(done / steps.length) * 100}%` }} />
        </div>
      </div>
      <ol className="space-y-3">
        {steps.map((step, index) => (
          <li key={step.title} className="flex items-start gap-3">
            <span
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sm font-semibold ${step.done ? 'bg-success-solid/15 text-success' : 'border border-border text-ink-muted'}`}
              aria-hidden
            >
              {step.done ? <Check size={16} /> : index + 1}
            </span>
            <div className="min-w-0 flex-1 space-y-2 pt-0.5">
              <p className={`text-sm font-semibold ${step.done ? 'text-ink-muted' : ''}`}>
                {step.title}
                {step.done && <span className="sr-only"> (done)</span>}
              </p>
              {step.body && <div className="text-sm text-ink-muted">{step.body}</div>}
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}

/**
 * LP-349: the fallback for a creator who has a link code: a small disclosure, closed at first.
 * LP-350: an unlinked creator can only have one if we sent it (Trybe never shows it, and Menu →
 * Creator shows links only once linked), so it says so.
 */
function HaveACode({ onLinked }: { onLinked: (next: MyCreatorApplication) => void }) {
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <button type="button" className="text-sm font-medium text-accent hover:underline" aria-expanded={false} onClick={() => setOpen(true)}>
        Did we send you a code?
      </button>
    );
  }
  return <PasteLink onLinked={onLinked} />;
}

function PasteLink({ onLinked }: { onLinked: (next: MyCreatorApplication) => void }) {
  const [link, setLink] = useState('');
  const action = useAction();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!link.trim()) return;
    void action.run(async () => {
      onLinked(await api.post<MyCreatorApplication>('/creators/me/trybe', { link: link.trim() }));
    }, { revalidate: false });
  };
  return (
    <form onSubmit={submit} className="space-y-2">
      <p>Paste the lifeportal.one link we sent you (with &ldquo;trybe=&rdquo; in it), or the 8-character code after it.</p>
      <div className="flex gap-2">
        <Input
          aria-label="Your code"
          className="min-w-0 flex-1"
          placeholder="lifeportal.one/join?trybe=…"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          inputMode="url"
          maxLength={CREATOR_SELF_LINK_MAX}
          value={link}
          onChange={(event) => setLink(event.target.value)}
        />
        <button type="submit" className="btn-primary shrink-0" disabled={action.pending || !link.trim()}>
          {action.pending ? 'Linking…' : 'Link'}
        </button>
      </div>
      {action.error && <ErrorNote message={action.error} />}
    </form>
  );
}

/** LP-345: once linked and approved, the checklist's last step lists the links to share. */
function LinkedVideos() {
  const stats = useApi<MyCreatorStats>(`/creators/me/stats?today=${todayLocal()}`);
  if (!stats.data || !stats.data.linked || !stats.data.videos.length) return null;
  return <ShareLinks videos={stats.data.videos} />;
}

/**
 * LP-345: each of the creator's own videos with its link to share (`shareUrl`, our join page with
 * the video's Trybe code) and a Copy button. Trybe's own share link is a page without the code,
 * so this is where a creator gets the link that counts.
 */
export const SHARE_HINT = 'Put this link in your bio or caption. Every sign-up through it counts for you.';

export function ShareLinks({ videos, hint = true }: { videos: MyCreatorVideo[]; hint?: boolean }) {
  return (
    <div className="space-y-2">
      {hint && <p className="text-sm text-ink-muted">{SHARE_HINT}</p>}
      <ul className="space-y-2">
        {videos.map((video, index) => (
          <li key={video.code ?? `waiting-${index}`} className="space-y-1">
            {videos.length > 1 && <p className="truncate text-xs text-ink-faint">{video.title || video.code || 'A video'}</p>}
            {video.shareUrl ? <ShareLink url={video.shareUrl} /> : <p className="text-sm text-ink-muted">Trybe hasn&rsquo;t given this video its code yet.</p>}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ShareLink({ url }: { url: string }) {
  const [copied, setCopied] = useState(false);
  const copy = useAction();
  return (
    <div className="flex items-center gap-2">
      <code className="min-w-0 flex-1 truncate rounded-lg bg-ink/5 px-2 py-1.5 text-xs text-ink">{url}</code>
      <button
        type="button"
        className="btn-ghost shrink-0"
        onClick={() =>
          void copy.run(async () => {
            await navigator.clipboard.writeText(url);
            setCopied(true);
            setTimeout(() => setCopied(false), 2000);
          }, { revalidate: false })
        }
      >
        {copied ? 'Copied' : 'Copy'}
      </button>
      <span className="sr-only" role="status">
        {copied ? 'Link copied.' : copy.error ? 'The link could not be copied.' : ''}
      </span>
    </div>
  );
}

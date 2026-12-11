'use client';

import Link from 'next/link';
import { Check, ExternalLink } from 'lucide-react';
import { useState, type FormEvent, type ReactNode } from 'react';
import { CREATOR_SELF_LINK_MAX, type MyCreatorApplication } from '@life-portal/shared-types';
import { api } from '../lib/api';
import { useAction } from '../lib/hooks';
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
      body: linked ? undefined : <p>It doesn&rsquo;t have to be posted publicly. Once Trybe approves it, you get your link.</p>,
    },
    {
      title: 'Paste your Trybe link',
      done: linked,
      body: linked ? undefined : <PasteLink onLinked={onChange} />,
    },
    {
      title: linked ? 'Linked to Trybe' : 'Linked',
      done: linked,
      body: linked ? (
        approved ? (
          <Link href="/settings/creator" className="font-medium text-accent hover:underline">
            See your results
          </Link>
        ) : (
          <p>Your numbers appear in Menu → Creator once you&rsquo;re approved.</p>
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
      <p>Your video&rsquo;s link from Trybe (lifeportal.one/join?trybe=…), or just the code after &ldquo;trybe=&rdquo;.</p>
      <div className="flex gap-2">
        <Input
          aria-label="Your Trybe link"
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

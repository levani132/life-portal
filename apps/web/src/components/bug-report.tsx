'use client';

import clsx from 'clsx';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Vibrate } from 'lucide-react';
import { FEEDBACK_MAX_LENGTH, type BugContext, type FeedbackKind } from '@life-portal/shared-types';
import { api } from '../lib/api';
import { revalidate, useAction } from '../lib/hooks';
import { REPORT_BUG_EVENT, SHAKE_CHANGED_EVENT, allowShake, openBugReport, shakeAllowed, setShakeAllowed, type BugReportFrom } from '../lib/team';
import { nativePluginAvailable } from '../lib/native';
import { NativeChrome } from '../lib/native-chrome';
import { Field, Input, Modal, Textarea } from './ui';
import { haptic } from '../lib/haptics';

type MotionPermission = { requestPermission?: () => Promise<'granted' | 'denied'> };

/**
 * "Report a problem" (LP-256, owner 2026-12-07; spec 049 for the team): from anywhere, for
 * everyone signed in. Menu → Report a problem, or shaking the phone, which is on unless the
 * person turns it off: in the iPhone app it is UIKit's own shake (no permission asked); elsewhere
 * the browser's motion events (iOS Safari asks for motion access once, from the switch below).
 *
 * The team's reports land on the board as bugs, as before; everyone else's go to the developer's
 * feedback inbox (`/feedback`). Either carries where it was seen (the screen's path, size, theme
 * and browser), never anything else from the account.
 */
export function BugReporter({ enabled, team }: { enabled: boolean; team: boolean }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState<BugReportFrom>({});
  const [kind, setKind] = useState<FeedbackKind>('problem');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [shaking, setShaking] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const action = useAction();
  const where = useRef<string>('');

  useEffect(() => {
    setShaking(shakeAllowed());
    const changed = (event: Event) => setShaking(Boolean((event as CustomEvent<boolean>).detail));
    window.addEventListener(SHAKE_CHANGED_EVENT, changed);
    return () => window.removeEventListener(SHAKE_CHANGED_EVENT, changed);
  }, []);

  const show = (detail: BugReportFrom = {}) => {
    where.current = window.location.pathname;
    setFrom(detail);
    setSent(null);
    setOpen(true);
  };

  useEffect(() => {
    if (!enabled) return;
    const onOpen = (event: Event) => show((event as CustomEvent<BugReportFrom>).detail ?? {});
    window.addEventListener(REPORT_BUG_EVENT, onOpen);
    return () => window.removeEventListener(REPORT_BUG_EVENT, onOpen);
  }, [enabled]);

  // The shake. In the iPhone app: the system's shake gesture, passed on by the app.
  useEffect(() => {
    if (!enabled || !shaking || !nativePluginAvailable('NativeChrome')) return;
    const handle = NativeChrome.addListener('shake', () => {
      haptic('warning');
      show();
    });
    return () => void handle.then((h) => h.remove()).catch(() => undefined);
  }, [enabled, shaking]);

  // Everywhere, the app too: three sharp jolts within a second, from the browser's motion events.
  // The app listens to both because an app built before LP-256 never sends `shake`, and UIKit's
  // shake does not reach every screen; opening the sheet twice is harmless. In the app iOS still
  // wants `requestPermission()` from a tap before it sends motion, but Capacitor grants it without
  // asking, so the first tap anywhere does it.
  useEffect(() => {
    if (!enabled || !shaking) return;
    const motion = (typeof DeviceMotionEvent !== 'undefined' ? DeviceMotionEvent : undefined) as MotionPermission | undefined;
    const unlock = () => void motion?.requestPermission?.().catch(() => undefined);
    const inApp = nativePluginAvailable('NativeChrome') && !!motion?.requestPermission;
    if (inApp) window.addEventListener('pointerdown', unlock, { once: true, capture: true });
    let jolts: number[] = [];
    let last = { x: 0, y: 0, z: 0 };
    const onMotion = (event: DeviceMotionEvent) => {
      const a = event.accelerationIncludingGravity;
      if (!a || a.x === null || a.y === null || a.z === null) return;
      const change = Math.abs(a.x - last.x) + Math.abs(a.y - last.y) + Math.abs(a.z - last.z);
      last = { x: a.x, y: a.y, z: a.z };
      if (change < 28) return;
      const now = Date.now();
      jolts = [...jolts.filter((at) => now - at < 1000), now];
      if (jolts.length >= 3) {
        jolts = [];
        haptic('warning');
        show();
      }
    };
    window.addEventListener('devicemotion', onMotion);
    return () => {
      window.removeEventListener('devicemotion', onMotion);
      if (inApp) window.removeEventListener('pointerdown', unlock, { capture: true });
    };
  }, [enabled, shaking]);

  async function toggleShake() {
    if (shaking) {
      setShakeAllowed(false);
      return;
    }
    // iOS Safari asks for motion access, and only from a tap; the app and other browsers do not.
    await allowShake();
  }

  if (!enabled) return null;
  const context = (): BugContext => ({
    path: where.current || pathname,
    viewport: `${window.innerWidth}×${window.innerHeight}`,
    theme: document.documentElement.dataset.theme,
    userAgent: navigator.userAgent.slice(0, 400),
    standalone: window.matchMedia('(display-mode: standalone)').matches,
  });
  const toBoard = team;
  return (
    <Modal
      open={open}
      onClose={() => setOpen(false)}
      title={from.foundInRef ? `Bug found on ${from.foundInRef}` : toBoard ? 'Report a bug' : 'Report a problem'}
      submitLabel={sent ? 'Close' : 'Send'}
      hideCancel={Boolean(sent)}
      pending={action.pending}
      error={action.error}
      onSubmit={() => {
        if (sent) return setOpen(false);
        void action.run(async () => {
          if (toBoard) {
            const made = await api.post<{ ref: string }>('/team/bugs', {
              title,
              description,
              context: context(),
              ...(from.foundInId ? { foundInId: from.foundInId } : {}),
            });
            await revalidate('/team/board');
            setSent(made.ref);
          } else {
            await api.post('/feedback', { kind, text: description, context: context() });
            setSent('thanks');
          }
          setTitle('');
          setDescription('');
        });
      }}
    >
      {sent ? (
        toBoard ? (
          <p className="text-sm">
            Sent as <strong>{sent}</strong>. It is on the board, in To do.
          </p>
        ) : (
          <p className="text-sm">Thank you. Every report is read, and the ones that sting help the most.</p>
        )
      ) : (
        <>
          {toBoard ? (
            <Field label="What went wrong">
              <Input value={title} onChange={(event) => setTitle(event.target.value)} required maxLength={200} placeholder="In a few words" />
            </Field>
          ) : (
            <>
              <p className="text-sm text-ink-muted">
                Something broken, confusing or annoying? Tell us. Bad feedback helps the most: it is how this gets better for everyone.
              </p>
              <div className="grid grid-cols-2 gap-2" role="group" aria-label="What kind of report">
                {([['problem', 'Something is wrong'], ['idea', 'An idea']] as const).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={kind === value}
                    onClick={() => setKind(value)}
                    className={clsx('rounded-xl border px-3 py-2 text-sm font-medium', kind === value ? 'border-accent bg-accent-solid/10 text-accent' : 'border-border text-ink-muted')}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </>
          )}
          <Field
            label={toBoard ? 'Steps, and what you expected' : kind === 'idea' ? 'Your idea' : 'What happened'}
            hint={`Sent with the screen (${where.current || pathname}), its size and theme, and the browser.`}
          >
            <Textarea rows={5} value={description} required={!toBoard} maxLength={FEEDBACK_MAX_LENGTH} onChange={(event) => setDescription(event.target.value)} />
          </Field>
          <button type="button" className="flex w-full items-center gap-3 rounded-xl border border-border px-3 py-2 text-left text-sm" onClick={() => void toggleShake()} aria-pressed={shaking}>
            <Vibrate size={18} className="shrink-0 text-accent" aria-hidden />
            <span className="flex-1">Shake the phone to report a problem</span>
            <span className="text-xs font-semibold text-ink-muted">{shaking ? 'On' : 'Off'}</span>
          </button>
        </>
      )}
    </Modal>
  );
}

const TIP_KEY = 'lp.tip.report';

/**
 * LP-256: Home says once that anyone can report a problem, and how, in the brand's voice: bad
 * feedback is the most welcome. Gone for good once dismissed (or after a report is opened from it).
 */
export function ReportTip() {
  const [show, setShow] = useState(false);
  // Safari on an iPhone sends no motion until it is asked from a tap: the tip offers that tap.
  const [needsTap, setNeedsTap] = useState(false);
  useEffect(() => {
    setNeedsTap(!shakeAllowed());
    try {
      setShow(!window.localStorage.getItem(TIP_KEY));
    } catch {
      setShow(false);
    }
  }, []);
  if (!show) return null;
  const dismiss = () => {
    try {
      window.localStorage.setItem(TIP_KEY, '1');
    } catch {
      /* shows again next time */
    }
    setShow(false);
  };
  return (
    <aside className="card mt-4 flex items-start gap-3 p-4" aria-label="Report a problem">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent-solid/15 text-accent">
        <Vibrate size={18} aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">
          Something wrong or annoying? <span className="desk:hidden">Shake your phone.</span>
          <span className="hidden desk:inline">Tell us.</span>
        </p>
        <p className="mt-0.5 text-sm text-ink-muted">Or Menu → Report a problem. Every report is read, and the bad ones help the most.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            className="btn-primary"
            onClick={() => {
              dismiss();
              openBugReport();
            }}
          >
            Report something
          </button>
          {needsTap && (
            <button type="button" className="btn-ghost desk:hidden" onClick={() => void allowShake().then((on) => on && dismiss())}>
              Turn on shaking
            </button>
          )}
          <button type="button" className="btn-ghost" onClick={dismiss}>
            Got it
          </button>
        </div>
      </div>
    </aside>
  );
}

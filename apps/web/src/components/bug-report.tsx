'use client';

import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { Vibrate } from 'lucide-react';
import type { BugContext } from '@life-portal/shared-types';
import { api } from '../lib/api';
import { revalidate, useAction } from '../lib/hooks';
import { REPORT_BUG_EVENT, SHAKE_KEY, type BugReportFrom } from '../lib/team';
import { Field, Input, Modal, Textarea } from './ui';
import { haptic } from '../lib/haptics';

type MotionPermission = { requestPermission?: () => Promise<'granted' | 'denied'> };

function shakeOn(): boolean {
  try {
    return window.localStorage.getItem(SHAKE_KEY) === 'on';
  } catch {
    return false;
  }
}

/**
 * Spec 049: report a bug from anywhere. For the team only: Menu → Report a bug, the board, or
 * shaking the phone (once switched on, on this device; iOS asks for motion access first). The
 * report carries where it was seen (the screen's path, size, theme and browser), never anything
 * from the account, and lands on the board as a bug to do.
 */
export function BugReporter({ enabled }: { enabled: boolean }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState<BugReportFrom>({});
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [shaking, setShaking] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const action = useAction();
  const where = useRef<string>('');

  useEffect(() => {
    setShaking(shakeOn());
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const show = (event: Event) => {
      setFrom((event as CustomEvent<BugReportFrom>).detail ?? {});
      where.current = window.location.pathname;
      setSent(null);
      setOpen(true);
    };
    window.addEventListener(REPORT_BUG_EVENT, show);
    return () => window.removeEventListener(REPORT_BUG_EVENT, show);
  }, [enabled]);

  // The shake: three sharp jolts within a second.
  useEffect(() => {
    if (!enabled || !shaking) return;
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
        where.current = window.location.pathname;
        setFrom({});
        setSent(null);
        setOpen(true);
      }
    };
    window.addEventListener('devicemotion', onMotion);
    return () => window.removeEventListener('devicemotion', onMotion);
  }, [enabled, shaking]);

  async function toggleShake() {
    if (shaking) {
      try {
        window.localStorage.removeItem(SHAKE_KEY);
      } catch {
        /* the setting just does not stick */
      }
      setShaking(false);
      return;
    }
    const motion = (typeof DeviceMotionEvent !== 'undefined' ? DeviceMotionEvent : undefined) as MotionPermission | undefined;
    if (motion?.requestPermission && (await motion.requestPermission().catch(() => 'denied')) !== 'granted') return;
    try {
      window.localStorage.setItem(SHAKE_KEY, 'on');
    } catch {
      /* on for this visit only */
    }
    setShaking(true);
  }

  if (!enabled) return null;
  const context = (): BugContext => ({
    path: where.current || pathname,
    viewport: `${window.innerWidth}×${window.innerHeight}`,
    theme: document.documentElement.dataset.theme,
    userAgent: navigator.userAgent.slice(0, 400),
    standalone: window.matchMedia('(display-mode: standalone)').matches,
  });
  return (
    <Modal
      open={open}
      onClose={() => setOpen(false)}
      title={from.foundInRef ? `Bug found on ${from.foundInRef}` : 'Report a bug'}
      submitLabel={sent ? 'Close' : 'Send'}
      pending={action.pending}
      error={action.error}
      onSubmit={() => {
        if (sent) return setOpen(false);
        void action.run(async () => {
          const made = await api.post<{ ref: string }>('/team/bugs', {
            title,
            description,
            context: context(),
            ...(from.foundInId ? { foundInId: from.foundInId } : {}),
          });
          await revalidate('/team/board');
          setTitle('');
          setDescription('');
          setSent(made.ref);
        });
      }}
    >
      {sent ? (
        <p className="text-sm">
          Sent as <strong>{sent}</strong>. It is on the board, in To do.
        </p>
      ) : (
        <>
          <Field label="What went wrong">
            <Input value={title} onChange={(event) => setTitle(event.target.value)} required maxLength={200} placeholder="In a few words" />
          </Field>
          <Field label="Steps, and what you expected" hint={`Sent with the screen (${where.current || pathname}), its size and theme, and the browser.`}>
            <Textarea rows={5} value={description} onChange={(event) => setDescription(event.target.value)} />
          </Field>
          <button type="button" className="flex w-full items-center gap-3 rounded-xl border border-border px-3 py-2 text-left text-sm" onClick={() => void toggleShake()}>
            <Vibrate size={18} className="shrink-0 text-accent" aria-hidden />
            <span className="flex-1">Shake the phone to report a bug</span>
            <span className="text-xs font-semibold text-ink-muted">{shaking ? 'On' : 'Off'}</span>
          </button>
        </>
      )}
    </Modal>
  );
}

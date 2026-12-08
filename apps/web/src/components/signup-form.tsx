'use client';

import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { ApiError } from '../lib/api';
import { useAuth } from '../lib/auth-context';
import { appleOffered, authCapabilities } from '../lib/auth-capabilities';
import { ErrorNote, Field, Input } from './ui';
import { GoogleButton, OrDivider } from './google-button';
import { AppleButton } from './apple-button';
import { LegalAgreement } from './legal-page';
import { APP_WORDMARK } from '../lib/brand';

/**
 * Creating an account: email (with the emailed code, LP-48), Google or Apple, behind the two
 * ticks. Used by `/register` and by the creator join page `/join` (LP-287), which keeps the
 * visitor on the same page after sign-up (`to`, and `returnTo` for Google and Apple).
 */
export function SignupForm({
  title = 'Create your portal',
  intro,
  to,
  returnTo,
  heading: Heading = 'h1',
}: {
  heading?: 'h1' | 'h2';
  title?: string;
  intro?: ReactNode;
  to?: string;
  returnTo?: string;
}) {
  const { register, confirmSignup } = useAuth();
  const [form, setForm] = useState({
    name: '',
    email: '',
    password: '',
    inviteCode: '',
  });
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [canGoogle, setCanGoogle] = useState(false);
  const [canApple, setCanApple] = useState(false);
  const [needsInvite, setNeedsInvite] = useState(false);
  const [agreed, setAgreed] = useState(false);
  // Owner, 2026-12-08: LifePortal is for people 16 or older (it was briefly 18).
  const [adult, setAdult] = useState(false);
  /** LP-48: the address a code was sent to; the form then asks for the code. */
  const [sentTo, setSentTo] = useState<{
    email: string;
    minutes: number;
  } | null>(null);
  const [code, setCode] = useState('');
  const [resent, setResent] = useState(false);

  useEffect(() => {
    void authCapabilities().then((caps) => {
      setCanGoogle(caps.google);
      setCanApple(appleOffered(caps));
      setNeedsInvite(caps.inviteRequired === true);
    });
  }, []);

  const set = (key: keyof typeof form) => (event: React.ChangeEvent<HTMLInputElement>) => setForm((previous) => ({ ...previous, [key]: event.target.value }));

  async function submit(event?: React.FormEvent) {
    event?.preventDefault();
    setPending(true);
    setError(null);
    try {
      const waiting = await register(
        {
          name: form.name,
          email: form.email,
          password: form.password,
          // Only sent when filled in; the API requires it if the server sets an invite code.
          inviteCode: form.inviteCode || undefined,
          agreed,
          adult,
        },
        to,
      );
      if (waiting) {
        setResent(Boolean(sentTo));
        setSentTo({ email: waiting.email, minutes: waiting.minutes });
        setCode('');
      }
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not create the account.');
    } finally {
      setPending(false);
    }
  }

  async function confirm(event: React.FormEvent) {
    event.preventDefault();
    if (!sentTo) return;
    setPending(true);
    setError(null);
    try {
      await confirmSignup(sentTo.email, code, to);
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not create the account.');
    } finally {
      setPending(false);
    }
  }

  if (sentTo) {
    return (
      <div className="w-full">
        <Heading className="mb-1 text-lg font-semibold tracking-tight">Check your email</Heading>
        <p className="mb-6 text-sm text-ink-muted">
          We sent a 6-digit code to <span className="font-medium text-ink">{sentTo.email}</span>. It works for {sentTo.minutes} minutes. If this address already
          has an account, the email says so instead.
        </p>
        <form onSubmit={confirm} className="card space-y-4 p-5">
          <Field label="Code">
            <Input
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              required
              autoFocus
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
              className="text-center font-mono text-lg tracking-[0.4em]"
            />
          </Field>
          {error && <ErrorNote message={error} />}
          {resent && !error && <p className="text-xs text-ink-faint">A new code is on its way; the old one no longer works.</p>}
          <button type="submit" className="btn-primary w-full" disabled={pending || code.length !== 6}>
            {pending ? 'Creating…' : 'Create account'}
          </button>
          <div className="flex items-center justify-between text-xs">
            <button type="button" className="text-accent hover:underline" onClick={() => void submit()} disabled={pending}>
              Send a new code
            </button>
            <button
              type="button"
              className="text-ink-muted hover:underline"
              onClick={() => {
                setSentTo(null);
                setError(null);
                setResent(false);
              }}
            >
              Use a different email
            </button>
          </div>
        </form>
        <p className="mt-4 text-center text-xs text-ink-faint">
          Already have an account?{' '}
          <Link href="/login" className="text-accent hover:underline">
            Sign in
          </Link>
        </p>
      </div>
    );
  }

  return (
    <div className="w-full">
      <Heading className="mb-1 text-lg font-semibold tracking-tight">{title}</Heading>
      <p className="mb-6 text-sm text-ink-muted">{intro ?? 'Keep your personal information safe with a password you don’t use anywhere else.'}</p>

      <form onSubmit={submit} className="card space-y-4 p-5">
        {/* One box for both ways of signing up: health information needs a clear yes. */}
        <label className="flex items-start gap-3 text-sm text-ink-muted">
          <input
            type="checkbox"
            className="mt-0.5 h-5 w-5 shrink-0 accent-[rgb(var(--accent-solid))]"
            checked={agreed}
            onChange={(event) => setAgreed(event.target.checked)}
            required
          />
          <span>
            I agree that {APP_WORDMARK} stores the health information I enter, such as food, body weight and training, to show it back to me and to the people I
            choose.
          </span>
        </label>
        <label className="flex items-start gap-3 text-sm text-ink-muted">
          <input
            type="checkbox"
            className="mt-0.5 h-5 w-5 shrink-0 accent-[rgb(var(--accent-solid))]"
            checked={adult}
            onChange={(event) => setAdult(event.target.checked)}
            required
          />
          <span>I am 16 or older.</span>
        </label>
        {(canGoogle || canApple) && (
          <>
            <div className={agreed && adult ? 'space-y-3' : 'pointer-events-none space-y-3 opacity-50'} aria-disabled={!(agreed && adult)}>
              {canApple && <AppleButton label="Sign up with Apple" returnTo={returnTo} />}
              {canGoogle && <GoogleButton label="Sign up with Google" options={returnTo ? { returnTo } : undefined} />}
            </div>
            <OrDivider />
          </>
        )}
        <Field label="Name">
          <Input required value={form.name} onChange={set('name')} />
        </Field>
        <Field label="Email">
          <Input type="email" autoComplete="email" required value={form.email} onChange={set('email')} />
        </Field>
        <Field label="Password" hint="At least 10 characters, and not a common password.">
          <Input type="password" autoComplete="new-password" required minLength={10} value={form.password} onChange={set('password')} />
        </Field>
        {needsInvite && (
          <Field label="Invite code" hint="Creating an account needs an invitation for now.">
            <Input required value={form.inviteCode} onChange={set('inviteCode')} />
          </Field>
        )}

        {error && <ErrorNote message={error} />}

        <button type="submit" className="btn-primary w-full" disabled={pending}>
          {pending ? 'Creating…' : 'Create account'}
        </button>
        <LegalAgreement action="creating an account" />
      </form>

      <p className="mt-4 text-center text-xs text-ink-faint">
        Already have one?{' '}
        <Link href="/login" className="text-accent hover:underline">
          Sign in
        </Link>
      </p>
    </div>
  );
}

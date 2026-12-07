'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { nextPath } from '../../lib/next-path';
import { useEffect, useState } from 'react';
import { ApiError, SIGNED_OUT_REASON_KEY } from '../../lib/api';
import { appleOffered, authCapabilities } from '../../lib/auth-capabilities';
import { useAuth } from '../../lib/auth-context';
import { ErrorNote, Field, Input } from '../../components/ui';
import { GoogleButton, OrDivider } from '../../components/google-button';
import { AppleButton } from '../../components/apple-button';
import { LegalAgreement } from '../../components/legal-page';
import { LandingFooter, LandingIntro, PublicHeader } from '../../components/landing';

export default function LoginPage() {
  const { login, user, loading } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [upgraded, setUpgraded] = useState(false);
  const [resetDone, setResetDone] = useState(false);
  const [canReset, setCanReset] = useState(false);
  const [canGoogle, setCanGoogle] = useState(false);
  const [canApple, setCanApple] = useState(false);

  useEffect(() => {
    setResetDone(new URLSearchParams(window.location.search).get('reset') === 'done');
    void authCapabilities().then((caps) => {
      setCanReset(caps.passwordReset);
      setCanGoogle(caps.google);
      setCanApple(appleOffered(caps));
    });
  }, []);

  // Issue #27: everyone was signed out once when sign-in sessions were rebuilt. Say why.
  useEffect(() => {
    try {
      setUpgraded(window.localStorage.getItem(SIGNED_OUT_REASON_KEY) === 'upgrade');
    } catch {
      setUpgraded(false);
    }
  }, []);

  // Already signed in: no reason to show the form.
  useEffect(() => {
    // Spec 046: back to where a visitor came from (a portal), never outside the app.
    if (!loading && user) router.replace(nextPath(window.location.search));
  }, [loading, user, router]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      await login(email, password);
      try {
        window.localStorage.removeItem(SIGNED_OUT_REASON_KEY);
      } catch {
        // Nothing to clean up.
      }
    } catch (caught) {
      setError(caught instanceof ApiError ? caught.message : 'Could not sign in.');
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="mx-auto grid min-h-[100dvh] max-w-6xl grid-rows-[auto_1fr_auto] px-5 pt-[var(--top-chrome)]">
      <PublicHeader signIn={false} />
      <div className="grid items-center gap-5 py-2 sm:gap-10 sm:py-4 lg:grid-cols-[1.25fr_1fr] lg:gap-14">
        <LandingIntro />
        <div className="mx-auto w-full max-w-sm">
          <h2 className="mb-2 text-lg font-semibold sm:mb-3">Sign in</h2>
        {resetDone && (
          <p role="status" className="card mb-4 p-4 text-sm">
            Your password was changed and every device was signed out. Sign in with the new password.
          </p>
        )}

        {upgraded && !resetDone && (
          <p role="status" className="card mb-4 p-4 text-sm text-ink-muted">
            We made sign-in more secure, so everyone has to sign in again once. Anything you saved
            on this device that hadn&apos;t been sent yet is still here and will be sent after you
            sign in.
          </p>
        )}

        <form onSubmit={submit} className="card space-y-2.5 p-4 sm:space-y-4 sm:p-5">
          {(canGoogle || canApple) && (
            <>
              {canApple && <AppleButton />}
              {canGoogle && <GoogleButton />}
              <OrDivider />
            </>
          )}
          <Field label="Email">
            <Input
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </Field>
          <Field label="Password">
            <Input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </Field>

          {error && <ErrorNote message={error} />}

          <button type="submit" className="btn-primary w-full" disabled={pending}>
            {pending ? 'Signing in…' : 'Sign in'}
          </button>
          {canReset && (
            <p className="text-center text-xs">
              <Link href="/forgot-password" className="text-ink-muted hover:underline">
                Forgot password?
              </Link>
            </p>
          )}
        </form>

          {/* LP-244: on a phone the header's "Create account" says it; the line would make the page scroll. */}
          <p className="mt-4 hidden text-center text-sm text-ink-muted sm:block">
            New here?{' '}
            <Link href="/register" className="font-medium text-accent hover:underline">
              Create an account
            </Link>
            . It is free.
          </p>
          <div className="mt-3">
            <LegalAgreement action="signing in" />
          </div>
        </div>
      </div>
      <LandingFooter />
    </div>
  );
}

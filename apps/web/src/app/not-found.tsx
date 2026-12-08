import Link from 'next/link';

/**
 * LP-221: an address that does not exist, in the app's own theme (light and dark) and inside the
 * shell, with a way back home. Without it the framework drew its own white "404" screen.
 */
export default function NotFound() {
  return (
    <div className="mx-auto max-w-md px-4 py-16 text-center text-ink">
      <p className="text-sm font-semibold text-ink-muted">404</p>
      <h1 className="mt-1 text-lg font-bold">This page does not exist</h1>
      <p className="mt-2 text-sm text-ink-muted">The address may be mistyped, or what was here has moved or been removed.</p>
      <Link href="/" className="btn-primary mt-5 inline-flex">
        Back to Home
      </Link>
    </div>
  );
}

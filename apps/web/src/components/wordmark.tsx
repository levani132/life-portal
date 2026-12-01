import clsx from 'clsx';
import { Caveat } from 'next/font/google';
import { APP_WORDMARK } from '../lib/brand';

/** The hand that writes "Plus" under the name. Served by the app itself, like every other asset. */
const hand = Caveat({ subsets: ['latin'], weight: '700', display: 'swap' });

/**
 * The app's name as its mark: one word, one colour. Deliberately plain, and not two-toned:
 * another company's logo writes the same word in two tones. For a person on Plus (owner,
 * 2026-12-01; LP-89) "Plus" is written by hand under its right end, in the accent colour. It
 * hangs outside the word's box, so the name stays where it was.
 */
export function Wordmark({ className, plus }: { className?: string; plus?: boolean }) {
  return (
    <span className={clsx('relative inline-block font-bold tracking-tight text-ink', className)}>
      {APP_WORDMARK}
      {plus && (
        <span className={clsx(hand.className, 'pointer-events-none absolute -right-[0.5em] top-[0.58em] -rotate-6 text-[0.85em] leading-none tracking-normal text-accent')}>
          Plus
        </span>
      )}
    </span>
  );
}

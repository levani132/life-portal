import clsx from 'clsx';
import { Caveat } from 'next/font/google';
import { APP_WORDMARK } from '../lib/brand';

/** The hand that writes "Plus" beside the name. Served by the app itself, like every other asset. */
const hand = Caveat({ subsets: ['latin'], weight: '700', display: 'swap' });

/**
 * The app's name as its mark: one word, one colour. Deliberately plain, and not two-toned:
 * another company's logo writes the same word in two tones. For a person on Plus (owner,
 * 2026-12-01; LP-89) "Plus" is written by hand beside it, in the accent colour and half again as
 * large as the name: a script face has small letters, and under the name at the name's size it
 * could not be read on a phone.
 */
export function Wordmark({ className, plus }: { className?: string; plus?: boolean }) {
  return (
    <span className={clsx('inline-flex items-baseline whitespace-nowrap font-bold tracking-tight text-ink', className)}>
      {APP_WORDMARK}
      {plus && (
        <span className={clsx(hand.className, 'ml-[0.2em] inline-block -rotate-6 text-[1.5em] leading-none tracking-normal text-accent')}>Plus</span>
      )}
    </span>
  );
}

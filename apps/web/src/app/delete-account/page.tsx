import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalPage, LegalSection } from '../../components/legal-page';
import { APP_WORDMARK, PRIVACY_EMAIL } from '../../lib/brand';

export const metadata: Metadata = { title: `Delete your account · ${APP_WORDMARK}` };

/**
 * How to delete an account, readable without signing in: Google Play and the App Store ask for a
 * web page that does this, for people who no longer have the app. It must say what the app does
 * (spec 038, `docs/modules/account.md`), like the privacy policy.
 */
export default function DeleteAccountPage() {
  return (
    <LegalPage
      title="Delete your account"
      lead={`How to delete your ${APP_WORDMARK} account and everything in it, or only some of your data, in the app or by email.`}
    >
      <LegalSection title="In the app">
        <p>
          Open <strong>Menu → Your data and account</strong> and choose <strong>Delete my account</strong>. You confirm with your
          password, or by typing your email address if you sign in with Google. It works the same in the app and on{' '}
          <Link href="/settings/data">lifeportal.one</Link>.
        </p>
        <p>Before you go, you can take a copy of everything on the same page with <strong>Download your data</strong>.</p>
      </LegalSection>

      <LegalSection title="Without the app">
        <p>
          Write to <a href={`mailto:${PRIVACY_EMAIL}?subject=Delete%20my%20account`}>{PRIVACY_EMAIL}</a> from the email address
          your account uses, asking for it to be deleted. We confirm by replying to that address and delete the account within
          a month, usually within a few days.
        </p>
      </LegalSection>

      <LegalSection title="Delete some of your data and keep the account">
        <ul>
          <li>Any meal, food, weigh-in, workout, plan, post, comment or photo: open it and choose <strong>Delete</strong>.</li>
          <li>Meal scans: in the AI coach, open <strong>Your scans</strong> and delete one. Progress photos: Training → Progress photos.</li>
          <li>The AI chat: <strong>Clear the conversation</strong>, and delete any fact it remembers about you, in the chat.</li>
          <li>Anything you cannot delete yourself: write to <a href={`mailto:${PRIVACY_EMAIL}`}>{PRIVACY_EMAIL}</a> saying what, from the address your account uses.</li>
        </ul>
        <p>Deleted data is removed at once, not hidden.</p>
      </LegalSection>

      <LegalSection title="What is deleted with the account">
        <ul>
          <li>Everything at once, with no waiting period: your account, everything you logged (food, weight, training), your posts, photos, comments, likes and messages, including conversations you were in.</li>
          <li>A Plus subscription bought on the web is cancelled first.</li>
          <li>What other people already saved from your posts (a food, an exercise, a plan) stays with them, without your name.</li>
          <li>Backups made by our database provider expire on its schedule, within weeks. Payment records our reseller must keep by law stay with it.</li>
        </ul>
        <p>
          The <Link href="/privacy">privacy policy</Link> says what is stored and for how long.
        </p>
      </LegalSection>
    </LegalPage>
  );
}

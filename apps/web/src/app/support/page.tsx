import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalPage, LegalSection } from '../../components/legal-page';
import { APP_WORDMARK, SUPPORT_EMAIL } from '../../lib/brand';

export const metadata: Metadata = { title: `Support · ${APP_WORDMARK}` };

/**
 * LP-74: the support page the App Store and Google Play link to, readable without signing in.
 * Answers only what the app does today; anything else goes to the support address.
 */
export default function SupportPage() {
  return (
    <LegalPage title="Support" lead={`Help with ${APP_WORDMARK}: the common questions, and how to reach us.`}>
      <LegalSection title="Write to us">
        <p>
          Email <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>. A person reads every message, usually within two working days.
          Say which phone or browser you use and what you expected to happen.
        </p>
      </LegalSection>

      <LegalSection title="Signing in">
        <p>
          Forgot your password: <Link href="/forgot-password">reset it here</Link>. If you signed up with Google or Apple, sign in the
          same way; you can add a password later with &ldquo;Forgot password&rdquo;. If you chose Apple&rsquo;s Hide My Email, our emails
          reach you through Apple&rsquo;s relay address.
        </p>
      </LegalSection>

      <LegalSection title="Notifications">
        <p>
          Turn them on in <strong>Settings → Notifications</strong>, and allow them when your phone asks. Each kind can be switched off
          there. If none arrive, check that the phone allows notifications for {APP_WORDMARK} in its own settings.
        </p>
      </LegalSection>

      <LegalSection title="Apple Health and Health Connect">
        <p>
          Connect them in the app&rsquo;s settings. What is read and why is in the <Link href="/privacy">privacy policy</Link>; disconnecting
          deletes what was imported.
        </p>
      </LegalSection>

      <LegalSection title="Your data and your account">
        <p>
          Everything is private until you share it. Download a copy, or delete the account and everything in it, from{' '}
          <strong>Menu → Your data and account</strong>, or see <Link href="/delete-account">how to delete your account</Link> without the app.
        </p>
      </LegalSection>

      <LegalSection title="Reporting a post or a person">
        <p>
          Use <strong>Report</strong> on the post, comment or profile, or block the person. Reports are read by a person and handled under
          the <Link href="/rules">community rules</Link>.
        </p>
      </LegalSection>
    </LegalPage>
  );
}

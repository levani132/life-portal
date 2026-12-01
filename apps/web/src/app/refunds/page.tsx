import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalPage, LegalSection } from '../../components/legal-page';
import { APP_WORDMARK, SUPPORT_EMAIL } from '../../lib/brand';

export const metadata: Metadata = { title: `Refunds and cancelling · ${APP_WORDMARK}` };

/**
 * Refunds and cancelling on a page of their own (LP-95), as a buyer and Paddle's review look for.
 * It restates Terms section 7 and adds nothing to it: change the two together.
 */
export default function RefundsPage() {
  return (
    <LegalPage title="Refunds and cancelling" lead={`How to cancel ${APP_WORDMARK} Plus, and when you get your money back. This is the same as section 7 of the Terms, in one place.`}>
      <LegalSection title="Refunds">
        <ul>
          <li>
            <strong>Within 14 days of your first payment:</strong> ask, and you get all of it back. You do not need to give a reason.
          </li>
          <li>
            <strong>Later payments</strong> (a renewal, monthly or yearly) are not refunded for the part of the month or year already started, unless the
            law where you live says otherwise.
          </li>
          <li>
            <strong>The free week:</strong> nothing is charged during it. Cancel before it ends and you pay nothing; if the first payment was taken
            because you did not cancel in time, the 14 days above apply to it.
          </li>
        </ul>
      </LegalSection>
      <LegalSection title="How to ask for a refund">
        <p>
          Write to <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> from the email address of your account, or reply to the receipt you got from
          Paddle. Our orders are handled by our online reseller Paddle.com, the Merchant of Record, which makes the refund to the card or method you
          paid with. It usually arrives within a few working days.
        </p>
      </LegalSection>
      <LegalSection title="Cancelling">
        <ul>
          <li>
            In the app: Menu → AI this month → Manage subscription, then cancel on the page that opens. You do not need to write to anyone.
          </li>
          <li>Plus then runs to the end of the month or year you paid for and does not renew. You keep everything you logged.</li>
          <li>Changed your mind before it ends? "Keep Plus" in the same place takes the cancellation back.</li>
          <li>Deleting your account cancels the subscription at once.</li>
        </ul>
      </LegalSection>
      <LegalSection title="More">
        <p>
          The full wording is in the <Link href="/terms">Terms</Link> (section 7); what Plus includes and costs is on the{' '}
          <Link href="/pricing">pricing page</Link>.
        </p>
      </LegalSection>
    </LegalPage>
  );
}

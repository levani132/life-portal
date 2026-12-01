import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalPage, LegalSection } from '../../components/legal-page';
import { APP_WORDMARK, SUPPORT_EMAIL } from '../../lib/brand';

export const metadata: Metadata = { title: `Pricing · ${APP_WORDMARK}` };

/**
 * The public price list (owner, 2026-12-01): readable without an account, as Paddle's review and
 * any buyer need. The numbers are the starting AI settings (`defaultAiSettings()`) and the Paddle
 * prices: change them here in the same change as either (docs/modules/billing.md).
 */
export default function PricingPage() {
  return (
    <LegalPage title="Pricing" lead={`${APP_WORDMARK} is free to use. Plus adds more of the AI, for one monthly price.`}>
      <LegalSection title="Free">
        <ul>
          <li>Food, training, weight and every tracker, with your history kept.</li>
          <li>Posts, friends, pages and messages.</li>
          <li>Reading meals from a photo with AI: 3 photos a month.</li>
          <li>The AI coach: 5 messages a day.</li>
          <li>One free week of Plus, once: a card is needed, and it becomes Plus when the week ends unless you cancel first.</li>
        </ul>
      </LegalSection>
      <LegalSection title="Plus · $5 or €5 a month">
        <ul>
          <li>Reading meals from a photo with AI for every meal: up to 150 photos a month (30 a day).</li>
          <li>Reading nutrition labels from a photo, and photos sent to the AI coach, from the same allowance.</li>
          <li>The AI coach every day: up to 60 messages a day, with memory of what matters to you.</li>
          <li>Answering the AI&rsquo;s questions about a meal never counts.</li>
          <li>Up to 10 pages of your own, instead of 3.</li>
          <li>The verified mark beside your name, once we have checked that the account is yours.</li>
          <li>A handwritten Plus on the LifePortal name in your app.</li>
          <li>Everything in Free.</li>
        </ul>
        <p>
          Start with a free week (your card is charged for the first month only when the week ends, and not at all if you
          cancel before then) or pay straight away. Billed monthly until you cancel; cancel any time and keep Plus to the
          end of the month you paid for. A full
          refund within 14 days of your first payment. Prices are before tax: VAT or sales tax for your country, where it applies, is added at checkout and shown before you pay.
        </p>
        <p>
          Our order process is conducted by our online reseller Paddle.com, the Merchant of Record for all our orders.
          See the <Link href="/terms">Terms</Link> (section 7) and the <Link href="/privacy">Privacy Policy</Link>.
        </p>
      </LegalSection>
      <LegalSection title="Questions">
        <p>
          Write to <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>.
        </p>
      </LegalSection>
    </LegalPage>
  );
}

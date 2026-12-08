import type { Metadata } from 'next';
import { APP_WORDMARK } from '../../lib/brand';
import { JoinView } from './join-view';

export const metadata: Metadata = {
  title: `Join ${APP_WORDMARK}`,
  description: 'Log food from a photo, train from a plan and ask an AI coach. Create a free account; Plus starts with a 7-day free trial.',
};

/** LP-287: the page creators link to (`/join?trybe=<id>`). */
export default function JoinPage() {
  return <JoinView />;
}

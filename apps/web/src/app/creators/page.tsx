import type { Metadata } from 'next';
import { APP_WORDMARK } from '../../lib/brand';
import { CreatorsView } from './creators-view';

export const metadata: Metadata = {
  title: `Creators · ${APP_WORDMARK}`,
  description: `Become a ${APP_WORDMARK} creator: free Plus while you are one, and commission through Trybe on the people you bring.`,
};

/** LP-279 (spec 063): what the creator program is, and the application for signed-in people. */
export default function CreatorsPage() {
  return <CreatorsView />;
}

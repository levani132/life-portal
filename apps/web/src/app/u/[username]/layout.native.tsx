import type { ReactNode } from 'react';
import { templateParams } from '../../../lib/native-build';

/** LP-130: the native build (only) makes this page once, as a template for every id. */
export async function generateStaticParams() {
  return templateParams('username');
}

export default function Layout({ children }: { children: ReactNode }) {
  return children;
}

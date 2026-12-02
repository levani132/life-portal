import type { AuthCapabilities } from '@life-portal/shared-types';
import { request } from './api';
import { isNativeApp } from './native';

/** What this server can do by email (#27) and with Google (#28). Nothing is offered when it can't say. */
export async function authCapabilities(): Promise<AuthCapabilities> {
  try {
    const caps = await request<AuthCapabilities>('/auth/capabilities', { anonymous: true });
    // LP-70: Google refuses to sign in inside an app's web view ("disallowed_useragent"); the
    // native app gets its own Google and Apple sign-in (LP-139).
    return isNativeApp() ? { ...caps, google: false } : caps;
  } catch {
    return { passwordReset: false, emailVerification: false, google: false };
  }
}

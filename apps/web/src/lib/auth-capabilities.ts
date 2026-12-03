import type { AuthCapabilities } from '@life-portal/shared-types';
import { request } from './api';
import { nativePlatform } from './native';
import { nativeAuthAvailable } from './native-auth';

/** What this server can do by email (#27) and with Google (#28). Nothing is offered when it can't say. */
export async function authCapabilities(): Promise<AuthCapabilities> {
  try {
    const caps = await request<AuthCapabilities>('/auth/capabilities', { anonymous: true });
    // LP-139: Google opens in the system's browser in the app, if this app build can do that.
    return nativeAuthAvailable() ? caps : { ...caps, google: false, apple: undefined };
  } catch {
    return { passwordReset: false, emailVerification: false, google: false };
  }
}

/**
 * LP-139: whether to offer Sign in with Apple here. The iPhone app uses Apple's own sheet (the
 * app's bundle id); the website and the Android app use Apple's web page (the Services ID).
 */
export function appleOffered(caps: AuthCapabilities): boolean {
  if (!caps.apple) return false;
  return nativePlatform() === 'ios' ? caps.apple.native : caps.apple.web;
}

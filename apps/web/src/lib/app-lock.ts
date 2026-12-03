'use client';

import { nativePlatform, nativePluginAvailable } from './native';

/**
 * LP-142: the optional app lock. On this device only (it is a fact about the phone, not the
 * account, so it is never sent to the server): when on, the app asks for Face ID, Touch ID or a
 * fingerprint (or the phone's passcode) when it starts, and again when it comes back after more
 * than `after` seconds in the background. While the app is in the background the screen is
 * covered, so the app switcher does not show it.
 */
export interface AppLockPreference {
  on: boolean;
  /** Seconds away before it asks again: 0 asks every time. */
  after: number;
}

export const APP_LOCK_AFTER_CHOICES = [0, 60, 300, 900] as const;
const KEY = 'lp.appLock';
const OFF: AppLockPreference = { on: false, after: 60 };

export function readAppLock(): AppLockPreference {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? 'null') as Partial<AppLockPreference> | null;
    if (!parsed || parsed.on !== true) return { ...OFF, after: validAfter(parsed?.after) };
    return { on: true, after: validAfter(parsed.after) };
  } catch {
    return OFF;
  }
}

export function writeAppLock(next: AppLockPreference): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Storage refused: the lock stays as it was.
  }
}

/** Forgotten with the account on sign-out, so the next person is not asked for someone's face. */
export function forgetAppLock(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* nothing kept */
  }
}

function validAfter(value: unknown): number {
  return APP_LOCK_AFTER_CHOICES.includes(value as (typeof APP_LOCK_AFTER_CHOICES)[number]) ? (value as number) : OFF.after;
}

/** Whether coming back to the app at `now` (ms) after leaving it at `leftAt` asks again. */
export function lockOnReturn(preference: AppLockPreference, leftAt: number | null, now: number): boolean {
  if (!preference.on) return false;
  if (leftAt === null) return true;
  return now - leftAt >= preference.after * 1000;
}

export type Biometry = 'Face ID' | 'Touch ID' | 'fingerprint' | 'face unlock' | 'passcode';

/** What this phone can unlock with, or `null` (a browser, or a phone with no lock at all). */
export async function availableBiometry(): Promise<Biometry | null> {
  if (!nativePlatform() || !nativePluginAvailable('BiometricAuthNative')) return null;
  try {
    const { BiometricAuth, BiometryType } = await import('@aparajita/capacitor-biometric-auth');
    const result = await BiometricAuth.checkBiometry();
    if (!result.deviceIsSecure && !result.isAvailable) return null;
    switch (result.biometryType) {
      case BiometryType.faceId:
        return 'Face ID';
      case BiometryType.touchId:
        return 'Touch ID';
      case BiometryType.fingerprintAuthentication:
        return 'fingerprint';
      case BiometryType.faceAuthentication:
        return 'face unlock';
      default:
        return result.deviceIsSecure ? 'passcode' : null;
    }
  } catch {
    return null;
  }
}

/** Asks the phone. Resolves `true` when the person passed, `false` when they cancelled or failed. */
export async function unlockWithBiometry(): Promise<boolean> {
  if (!nativePluginAvailable('BiometricAuthNative')) return false;
  try {
    const { BiometricAuth } = await import('@aparajita/capacitor-biometric-auth');
    await BiometricAuth.authenticate({
      reason: 'Unlock LifePortal',
      cancelTitle: 'Cancel',
      allowDeviceCredential: true,
      androidTitle: 'Unlock LifePortal',
      androidConfirmationRequired: false,
    });
    return true;
  } catch {
    return false;
  }
}

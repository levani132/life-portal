'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Lock } from 'lucide-react';
import {
  APP_LOCK_AFTER_CHOICES,
  availableBiometry,
  lockOnReturn,
  readAppLock,
  unlockWithBiometry,
  writeAppLock,
  type AppLockPreference,
  type Biometry,
} from '../lib/app-lock';
import { nativePluginAvailable } from '../lib/native';
import { Field, Panel, Select } from './ui';

/**
 * LP-142: the lock screen over the native app. Covers everything when the app starts with the
 * lock on, when it returns after the chosen time away, and while it is in the background (so the
 * app switcher shows the cover, not the screen). Asks the phone at once; "Unlock" asks again.
 * Nothing in a browser.
 */
export function AppLockScreen() {
  const [locked, setLocked] = useState(false);
  const [away, setAway] = useState(false);
  const asking = useRef(false);
  const leftAt = useRef<number | null>(null);

  const unlock = useCallback(async () => {
    if (asking.current) return;
    asking.current = true;
    const passed = await unlockWithBiometry();
    asking.current = false;
    if (passed) setLocked(false);
  }, []);

  useEffect(() => {
    // Without the plugin nobody could unlock: no lock at all (an older app build).
    if (!nativePluginAvailable('BiometricAuthNative')) return;
    if (lockOnReturn(readAppLock(), null, Date.now())) {
      setLocked(true);
      void unlock();
    }
    let removed = false;
    let remove: (() => Promise<void>) | undefined;
    void import('@capacitor/app')
      .then(({ App }) =>
        App.addListener('appStateChange', ({ isActive }) => {
          const preference = readAppLock();
          if (!isActive) {
            leftAt.current ??= Date.now();
            if (preference.on) setAway(true);
            return;
          }
          setAway(false);
          // Coming back from the Face ID sheet itself also reads as "active": not a new return.
          if (asking.current) return;
          const ask = lockOnReturn(preference, leftAt.current ?? Date.now(), Date.now());
          leftAt.current = null;
          if (ask) {
            setLocked(true);
            void unlock();
          }
        }),
      )
      .then((handle) => {
        if (removed) void handle.remove();
        else remove = () => handle.remove();
      })
      .catch(() => undefined);
    return () => {
      removed = true;
      void remove?.();
    };
  }, [unlock]);

  if (!locked && !away) return null;
  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center gap-6 bg-surface/80 px-8 text-center backdrop-blur-2xl"
      role="dialog"
      aria-modal="true"
      aria-label="LifePortal is locked"
      data-no-tab-swipe
    >
      <span className="flex h-16 w-16 items-center justify-center rounded-2xl bg-surface-raised text-ink">
        <Lock className="h-7 w-7" aria-hidden />
      </span>
      {locked && (
        <button type="button" className="btn-primary min-w-40" onClick={() => void unlock()}>
          Unlock
        </button>
      )}
    </div>,
    document.body,
  );
}

const AFTER_LABELS: Record<(typeof APP_LOCK_AFTER_CHOICES)[number], string> = {
  0: 'Every time',
  60: 'After 1 minute away',
  300: 'After 5 minutes away',
  900: 'After 15 minutes away',
};

/** Settings → "App lock", shown only in the app on a phone that has a lock. */
export function AppLockSettings() {
  const [biometry, setBiometry] = useState<Biometry | null>(null);
  const [preference, setPreference] = useState<AppLockPreference>(() => readAppLock());

  useEffect(() => {
    void availableBiometry().then(setBiometry);
  }, []);
  if (!biometry) return null;

  const save = (next: AppLockPreference) => {
    writeAppLock(next);
    setPreference(next);
  };

  return (
    <Panel title="App lock" description={`Ask for ${biometry} to open LifePortal on this phone. While the app is in the background its screen is hidden.`}>
      <label className="flex items-center gap-3">
        <input
          type="checkbox"
          className="h-5 w-5 shrink-0 accent-accent-solid"
          checked={preference.on}
          onChange={async (event) => {
            const on = event.target.checked;
            // Turning it on proves the person can unlock first, so nobody locks themselves out.
            if (on && !(await unlockWithBiometry())) return;
            save({ ...preference, on });
          }}
        />
        <span>Lock with {biometry}</span>
      </label>
      {preference.on && (
        <Field label="Ask again">
          <Select value={preference.after} onChange={(event) => save({ ...preference, after: Number(event.target.value) })}>
            {APP_LOCK_AFTER_CHOICES.map((seconds) => (
              <option key={seconds} value={seconds}>
                {AFTER_LABELS[seconds]}
              </option>
            ))}
          </Select>
        </Field>
      )}
    </Panel>
  );
}

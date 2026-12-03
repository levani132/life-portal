'use client';

import { useEffect, useState } from 'react';
import { availableBiometry } from '../lib/app-lock';
import { nativePlatform } from '../lib/native';
import { Panel } from './ui';

/** The native plugins the web app uses, by their native names (what `isPluginAvailable` checks). */
const EXPECTED = ['App', 'SplashScreen', 'StatusBar', 'Keyboard', 'LiveUpdate', 'Haptics', 'SecureStorage', 'BiometricAuthNative', 'Browser', 'Share', 'Filesystem', 'LpAuth', 'NativeChrome', 'LpHealth', 'LpLiveWorkout'];

interface Info {
  version?: string;
  build?: string;
  bundle?: string;
  plugins: string[];
  biometry?: string;
}

/**
 * Settings → "This app", only inside the native app: the app's version and build, the web-app
 * copy it runs (LP-130), and which native plugins this build has. A feature that does nothing on
 * a phone is most often a plugin missing from that build; this says so without Xcode.
 */
export function NativeAppInfo() {
  const [info, setInfo] = useState<Info | null>(null);
  useEffect(() => {
    if (!nativePlatform()) return;
    const capacitor = (window as Window & { Capacitor?: { isPluginAvailable?: (name: string) => boolean } }).Capacitor;
    const plugins = EXPECTED.filter((name) => capacitor?.isPluginAvailable?.(name));
    void (async () => {
      const next: Info = { plugins };
      try {
        const { App } = await import('@capacitor/app');
        const app = await App.getInfo();
        next.version = app.version;
        next.build = app.build;
      } catch {
        /* an old build: version unknown */
      }
      try {
        const { LiveUpdate } = await import('@capawesome/capacitor-live-update');
        next.bundle = (await LiveUpdate.getCurrentBundle()).bundleId ?? 'built in';
      } catch {
        /* no live updates in this build */
      }
      next.biometry = (await availableBiometry()) ?? 'none';
      setInfo(next);
    })();
  }, []);
  if (!info) return null;
  const missing = EXPECTED.filter((name) => !info.plugins.includes(name));
  return (
    <Panel title="This app" description="What this phone's copy of LifePortal is running. Useful when reporting a problem.">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-ink-muted">Version</dt>
        <dd className="break-all">{info.version ? `${info.version} (${info.build})` : 'unknown'}</dd>
        <dt className="text-ink-muted">Web app</dt>
        <dd className="break-all">{info.bundle ?? process.env.NEXT_PUBLIC_BUILD_ID ?? 'unknown'}</dd>
        <dt className="text-ink-muted">Unlock with</dt>
        <dd>{info.biometry}</dd>
        <dt className="text-ink-muted">Missing</dt>
        <dd className="break-all">{missing.length ? missing.join(', ') : 'nothing'}</dd>
      </dl>
    </Panel>
  );
}

'use client';

import { useEffect, useState } from 'react';
import type { PortalState } from '@life-portal/shared-types';
import { useApi } from '../lib/hooks';
import { loadPresence, setShowOnline, useShowOnline } from '../lib/presence';
import { Panel } from './ui';

/** Settings → Privacy: "Show when I'm online" (live presence and typing), both ways. */
export function OnlineStatusSetting() {
  const portal = useApi<PortalState>('/portal');
  const show = useShowOnline();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const available = !!portal.data?.access.messages && !portal.data.page;
  useEffect(() => {
    if (available && show === undefined) void loadPresence();
  }, [available, show]);
  if (!available || show === undefined) return null;
  return (
    <Panel title="Online status">
      <label className="flex items-start gap-3 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 h-5 w-5 shrink-0 accent-accent-solid"
          checked={show}
          disabled={busy}
          onChange={(event) => {
            setBusy(true);
            setError(null);
            void setShowOnline(event.target.checked)
              .catch(() => setError('Could not save. Try again.'))
              .finally(() => setBusy(false));
          }}
        />
        <span>
          Show when I&apos;m online
          <span className="block text-xs text-ink-muted">
            People you have a chat with see when you have the app open and when you are typing to them. Turn it off and they
            don&apos;t, and you don&apos;t see theirs either.
          </span>
          {error && <span className="block text-xs text-danger">{error}</span>}
        </span>
      </label>
    </Panel>
  );
}

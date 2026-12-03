'use client';

import { useEffect, useState } from 'react';
import { Panel } from './ui';
import { cappedScale, phoneScale, setTextSizeChoice, textSizeChoice, type TextSizeChoice } from '../lib/text-scale';

/**
 * LP-152: Settings → Text size. Shown only where the phone has a text size to follow (iPhone, the
 * Android app). This device only.
 */
export function TextSizeSettings() {
  const [phone, setPhone] = useState<number | null>(null);
  const [choice, setChoice] = useState<TextSizeChoice>('phone');
  useEffect(() => {
    setChoice(textSizeChoice());
    void phoneScale().then(setPhone);
  }, []);
  if (phone === null) return null;
  const shown = Math.round(cappedScale(phone) * 100);
  const capped = cappedScale(phone) !== Math.round(phone * 100) / 100;
  return (
    <Panel title="Text size">
      <div className="space-y-3 text-sm">
        {(['phone', 'standard'] as const).map((value) => (
          <label key={value} className="flex items-start gap-3">
            <input
              type="radio"
              name="text-size"
              className="mt-0.5 h-5 w-5 shrink-0 accent-accent-solid"
              checked={choice === value}
              onChange={() => {
                setChoice(value);
                setTextSizeChoice(value);
              }}
            />
            <span>
              {value === 'phone' ? `Follow the phone (${shown}%)` : 'Standard (100%)'}
              {value === 'phone' && capped && (
                <span className="block text-xs text-ink-muted">Your phone is set larger than the app can fit on a screen; it uses the largest that fits.</span>
              )}
            </span>
          </label>
        ))}
      </div>
    </Panel>
  );
}

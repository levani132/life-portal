'use client';

import clsx from 'clsx';
import { useEffect, useState } from 'react';
import {
  AI_EFFORTS,
  AI_TIERS,
  AI_TIER_LABELS,
  MEAL_GUESS_MODELS,
  type AiEffort,
  type AiSettings,
  type AiSettingsView,
  type AiTier,
  type AiTierSettings,
  type PortalState,
  PLUS_PRICE_DEFAULT,
} from '@life-portal/shared-types';
import { AppShell } from '../../../components/app-shell';
import { PageHeader } from '../../../components/page-header';
import { ErrorNote, Field, Input, Select, Spinner } from '../../../components/ui';
import { api } from '../../../lib/api';
import { useAction, useApi } from '../../../lib/hooks';

export default function AiSettingsPage() {
  return (
    <AppShell>
      <Settings />
    </AppShell>
  );
}

const dollars = (micros: number) => `$${(micros / 1_000_000).toFixed(2)}`;

/**
 * Spec 053 (LP-63): the developer's AI settings, per tier and global. Changes apply within half a
 * minute, without a deploy, and each save is written to the history below.
 */
function Settings() {
  const portal = useApi<PortalState>('/portal');
  const developer = portal.data?.cohort === 'developer';
  const view = useApi<AiSettingsView>(developer ? '/ai/admin/settings' : null);
  const [draft, setDraft] = useState<AiSettings | null>(null);
  const [tier, setTier] = useState<AiTier>('plus');
  const action = useAction();
  useEffect(() => {
    if (view.data && !draft) setDraft({ tiers: view.data.tiers, providers: view.data.providers, trialDays: view.data.trialDays, plusPriceCents: view.data.plusPriceCents, plusYearPriceCents: view.data.plusYearPriceCents });
  }, [view.data, draft]);
  if (!portal.data) return <Spinner />;
  if (!developer) return <ErrorNote message="AI settings are for the developer." />;
  if (!view.data || !draft) return <Spinner />;
  const data = view.data;
  const current = draft.tiers[tier];
  const setTierValue = <K extends keyof AiTierSettings>(key: K, value: AiTierSettings[K]) =>
    setDraft({ ...draft, tiers: { ...draft.tiers, [tier]: { ...current, [key]: value } } });
  const changed = JSON.stringify(draft) !== JSON.stringify({ tiers: data.tiers, providers: data.providers, trialDays: data.trialDays, plusPriceCents: data.plusPriceCents, plusYearPriceCents: data.plusYearPriceCents });

  const model = (key: 'photoModel' | 'photoFallbackModel' | 'chatModel' | 'chatFallbackModel', label: string, hint?: string) => (
    <Field label={label} hint={hint}>
      <Select value={current[key]} onChange={(event) => setTierValue(key, event.target.value)}>
        {MEAL_GUESS_MODELS.map((each) => (
          <option key={each.id} value={each.id} disabled={!data.keys[each.provider]}>
            {each.label} · ${each.inputPerMillion} / ${each.outputPerMillion}
            {data.keys[each.provider] ? '' : ' (no key)'}
          </option>
        ))}
      </Select>
    </Field>
  );
  const effort = (key: 'photoEffort' | 'chatEffort', label: string, hint?: string) => (
    <Field label={label} hint={hint}>
      <Select value={current[key]} onChange={(event) => setTierValue(key, event.target.value as AiEffort)}>
        {AI_EFFORTS.map((each) => (
          <option key={each} value={each}>
            {each}
          </option>
        ))}
      </Select>
    </Field>
  );
  const number = (key: keyof AiTierSettings, label: string, hint?: string) => (
    <Field label={label} hint={hint}>
      <Input inputMode="numeric" value={String(current[key])} onChange={(event) => setTierValue(key, Math.max(0, Math.round(Number(event.target.value) || 0)) as never)} />
    </Field>
  );

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <PageHeader title="AI settings" />
      <div className="flex gap-1.5" role="tablist" aria-label="Tier">
        {AI_TIERS.map((each) => (
          <button
            key={each}
            type="button"
            role="tab"
            aria-selected={tier === each}
            onClick={() => setTier(each)}
            className={clsx('rounded-full border px-3 py-1.5 text-sm font-medium', tier === each ? 'border-accent-solid bg-accent-solid/15 text-accent' : 'border-border text-ink-muted')}
          >
            {AI_TIER_LABELS[each]}
          </button>
        ))}
      </div>

      <section className="card space-y-3 p-5" aria-label={`${AI_TIER_LABELS[tier]} settings`}>
        <h2 className="font-semibold">{AI_TIER_LABELS[tier]}</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          {model('photoModel', 'Photo model', 'The meal guess and label reading.')}
          {model('photoFallbackModel', 'Photo fallback', 'Once the month’s budget is spent, or the first provider is off.')}
          {model('chatModel', 'Head coach model', 'Answers while the budget lasts.')}
          {model('chatFallbackModel', 'Assistant coach model', 'Takes over once the budget is spent.')}
          {number('photosPerMonth', 'Photos a month')}
          {number('photosPerDay', 'Photos a day', 'The spam cap.')}
          {number('followUpsPerDay', 'Free follow-ups a day', 'After answering questions; never counted as photos.')}
          {number('chatMessagesPerDay', 'Chat messages a day')}
          {number('chatTokensPerMonth', 'Chat tokens a month', 'Weighted by price: a cached re-read counts as a tenth. People see a percentage only.')}
          {number('maxReplyTokens', 'Longest chat reply (tokens)')}
          {effort('photoEffort', 'Photo thinking', 'More reads small things better, costs more and takes longer.')}
          {effort('chatEffort', 'Chat thinking')}
          {number('webSearchesPerMessage', 'Coach web searches per message', '0 turns web search off. About a cent each, counted in the budget.')}
          {number('lookupsPerAnswer', 'Lookups per answer', 'Diary and database look-ups the coach may make for one answer (1–30). Cards are not counted.')}
          <Field label="Monthly AI budget ($)" hint={`Past it, the fallback models. Now ${dollars(current.budgetMicros)}.`}>
            <Input inputMode="decimal" value={String(current.budgetMicros / 1_000_000)} onChange={(event) => setTierValue('budgetMicros', Math.max(0, Math.round((Number(event.target.value) || 0) * 1_000_000)))} />
          </Field>
        </div>
        <fieldset className="space-y-2">
          <legend className="label">Features</legend>
          {(
            [
              ['mealGuess', 'Meal guess from a photo'],
              ['questions', 'Questions in the review'],
              ['chat', 'AI chat'],
              ['labels', 'Reading nutrition labels'],
            ] as const
          ).map(([key, label]) => (
            <label key={key} className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="h-5 w-5 shrink-0 accent-accent-solid"
                checked={current.features[key]}
                onChange={(event) => setTierValue('features', { ...current.features, [key]: event.target.checked })}
              />
              {label}
            </label>
          ))}
        </fieldset>
      </section>

      <section className="card space-y-3 p-5">
        <h2 className="font-semibold">Everyone</h2>
        {(['anthropic', 'openai'] as const).map((provider) => (
          <div key={provider} className="grid items-end gap-3 sm:grid-cols-[1fr_1fr]">
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                className="h-5 w-5 shrink-0 accent-accent-solid"
                checked={draft.providers[provider].enabled}
                onChange={(event) => setDraft({ ...draft, providers: { ...draft.providers, [provider]: { ...draft.providers[provider], enabled: event.target.checked } } })}
              />
              {provider === 'anthropic' ? 'Anthropic' : 'OpenAI'} on · this month {dollars(data.providerSpend[provider])}
              {data.keys[provider] ? '' : ' · no key'}
            </label>
            <Field label="Monthly cap ($)" hint="Reached: the fallback model, or the AI rests.">
              <Input
                inputMode="decimal"
                value={String(draft.providers[provider].monthlyCapMicros / 1_000_000)}
                onChange={(event) => setDraft({ ...draft, providers: { ...draft.providers, [provider]: { ...draft.providers[provider], monthlyCapMicros: Math.max(0, Math.round((Number(event.target.value) || 0) * 1_000_000)) } } })}
              />
            </Field>
          </div>
        ))}
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Trial days">
            <Input inputMode="numeric" value={String(draft.trialDays)} onChange={(event) => setDraft({ ...draft, trialDays: Math.max(1, Math.round(Number(event.target.value) || 1)) })} />
          </Field>
          <Field label="Plus monthly price (USD cents)" hint="Shown to buyers; keep equal to the price in Paddle.">
            <Input inputMode="numeric" value={String(draft.plusPriceCents.usd)} onChange={(event) => setDraft({ ...draft, plusPriceCents: { ...draft.plusPriceCents, usd: Math.max(0, Math.round(Number(event.target.value) || 0)) } })} />
          </Field>
          <Field label="Plus monthly price (EUR cents)">
            <Input inputMode="numeric" value={String(draft.plusPriceCents.eur)} onChange={(event) => setDraft({ ...draft, plusPriceCents: { ...draft.plusPriceCents, eur: Math.max(0, Math.round(Number(event.target.value) || 0)) } })} />
          </Field>
          {(['usd', 'eur'] as const).map((currency) => (
            <Field key={currency} label={`Plus yearly price (${currency.toUpperCase()} cents)`}>
              <Input
                inputMode="numeric"
                value={String(draft.plusYearPriceCents?.[currency] ?? PLUS_PRICE_DEFAULT.year[currency])}
                onChange={(event) =>
                  setDraft({ ...draft, plusYearPriceCents: { ...(draft.plusYearPriceCents ?? PLUS_PRICE_DEFAULT.year), [currency]: Math.max(0, Math.round(Number(event.target.value) || 0)) } })
                }
              />
            </Field>
          ))}
        </div>
      </section>

      {action.error && <ErrorNote message={action.error} />}
      <div className="flex gap-2">
        <button
          type="button"
          className="btn-primary"
          disabled={!changed || action.pending}
          onClick={() =>
            void action.run(async () => {
              const saved = await api.put<AiSettingsView>('/ai/admin/settings', draft);
              await view.mutate(saved, false);
              setDraft({ tiers: saved.tiers, providers: saved.providers, trialDays: saved.trialDays, plusPriceCents: saved.plusPriceCents, plusYearPriceCents: saved.plusYearPriceCents });
            })
          }
        >
          {action.pending ? 'Saving…' : 'Save'}
        </button>
        {changed && (
          <button type="button" className="btn-ghost" onClick={() => setDraft({ tiers: data.tiers, providers: data.providers, trialDays: data.trialDays, plusPriceCents: data.plusPriceCents, plusYearPriceCents: data.plusYearPriceCents })}>
            Undo changes
          </button>
        )}
      </div>

      <section className="card space-y-2 p-5">
        <h2 className="font-semibold">History</h2>
        {data.history.length === 0 && <p className="text-sm text-ink-muted">Not changed yet: these are the starting settings.</p>}
        <ul className="space-y-1.5 text-xs">
          {data.history.map((entry, index) => (
            <li key={index}>
              <span className="text-ink-faint">{new Date(entry.at).toLocaleString()} · {entry.by}</span>
              <span className="block break-words text-ink-muted">{entry.summary}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

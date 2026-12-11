'use client';

import { useRef, useState, type FormEvent } from 'react';
import { TRYBE_UNAVAILABLE_TEXT, creatorBonusHoldText, type CreatorBonusCreator, type CreatorBonusLine, type CreatorBonusList } from '@life-portal/shared-types';
import { ErrorNote, Field, Input, Modal, Spinner } from '../../../components/ui';
import { api } from '../../../lib/api';
import { useAction, useApi } from '../../../lib/hooks';
import { todayLocal } from '../../../lib/local-day';

/** Minor units in the amount's own currency (JPY has none, USD two). Never converted. */
function money(cents: number, currency: string): string {
  try {
    const format = new Intl.NumberFormat(undefined, { style: 'currency', currency });
    const digits = format.resolvedOptions().maximumFractionDigits ?? 2;
    return format.format(cents / 10 ** digits);
  } catch {
    return `${(cents / 100).toFixed(2)} ${currency}`;
  }
}
const shortDate = (value: string) => new Date(`${value.slice(0, 10)}T12:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const percent = (bp: number) => `${(bp / 100).toLocaleString(undefined, { maximumFractionDigits: 2 })}%`;

type Marking = { creator: CreatorBonusCreator; line: CreatorBonusLine };

/**
 * LP-331: Manual Bonuses for creators, developer only. Trybe credits a payment only within 7 days
 * of the customer's last click, so the rest is listed here and sent by hand in Trybe, then marked
 * as sent so it is never listed again. Amounts stay in the payments' currency.
 */
export function BonusesSection() {
  const list = useApi<CreatorBonusList>(`/creators/admin/bonuses?today=${todayLocal()}`, { revalidateOnFocus: true });
  const [marking, setMarking] = useState<Marking | null>(null);
  const [rateOpen, setRateOpen] = useState(false);
  const data = list.data;
  const owing = data?.creators.filter((creator) => creator.lines.some((line) => line.payments.length || line.waiting.count || line.carryCents)) ?? [];
  return (
    <section aria-labelledby="bonuses-title" className="mt-8 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="bonuses-title" className="text-lg font-semibold tracking-tight">
          Bonuses to send
        </h2>
        {data && (
          <button type="button" className="btn-ghost" onClick={() => setRateOpen(true)}>
            Commission {percent(data.rateBp)}
          </button>
        )}
      </div>
      <div className="card space-y-1 p-4 text-sm text-ink-muted">
        <p>
          Trybe pays a creator only for payments within 7 days of the customer&rsquo;s last click on their link. The rest is listed here, once a payment is 14 days
          old: pay it as a Manual Bonus through Trybe, never directly.
        </p>
        <p>
          In Trybe: <span className="font-medium text-ink">Creators → Programs → Manage → open the program → ⋯ next to the creator → Send Bonus</span>; then press
          Mark as sent here.
        </p>
      </div>
      {list.error && <ErrorNote message="The bonuses could not be loaded." />}
      {!data ? (
        !list.error && <Spinner label="Working out the bonuses…" />
      ) : (
        <>
          {data.codesUnavailable && <p className="text-sm text-warning">Trybe&rsquo;s submissions could not be read, so no creator can be named: {TRYBE_UNAVAILABLE_TEXT[data.codesUnavailable]}</p>}
          {data.codesPartial && <p className="text-sm text-warning">Not every page of Trybe&rsquo;s submissions could be read: some payments may show up later.</p>}
          {data.unknownCodes.length > 0 && (
            <p className="text-sm text-ink-muted">
              Link codes Trybe does not name (nothing is listed for them):{' '}
              {data.unknownCodes.map((item) => `${item.code} (${item.payments} payment${item.payments === 1 ? '' : 's'})`).join(', ')}
            </p>
          )}
          <p className="text-xs text-ink-faint">
            {data.credited} payment{data.credited === 1 ? '' : 's'} credited by Trybe itself (within 7 days of the click): not bonuses.
          </p>
          {!owing.length ? (
            <p className="card p-4 text-sm text-ink-muted">Nothing to send now.</p>
          ) : (
            <ul className="space-y-3">
              {owing.map((creator) => (
                <CreatorBonus key={creator.creatorId} creator={creator} onMark={(line) => setMarking({ creator, line })} />
              ))}
            </ul>
          )}
          {data.history.length > 0 && (
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-ink-muted">Sent</h3>
              <ul className="card divide-y divide-border">
                {data.history.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 px-4 py-2 text-sm">
                    <span className="min-w-0 truncate font-medium">{item.creatorName}</span>
                    <span className="tabular text-ink-muted">
                      {money(item.amountCents, item.currency)} · {item.payments} payment{item.payments === 1 ? '' : 's'} · {shortDate(item.sentAt)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
      {marking && <MarkDialog marking={marking} onClose={() => setMarking(null)} onDone={() => void list.mutate()} />}
      {rateOpen && data && <RateDialog rateBp={data.rateBp} onClose={() => setRateOpen(false)} onDone={() => void list.mutate()} />}
    </section>
  );
}

function CreatorBonus({ creator, onMark }: { creator: CreatorBonusCreator; onMark: (line: CreatorBonusLine) => void }) {
  return (
    <li className="card space-y-3 p-4">
      <div className="min-w-0">
        <p className="font-semibold">{creator.name}</p>
        <p className="break-all text-xs text-ink-faint">{creator.creatorId}</p>
      </div>
      {creator.lines.map((line) =>
        // LP-334: nothing to send yet (only payments under 14 days old): one quiet line, no $0.00.
        // LP-338: the figure is the commission those payments will add, never what was paid.
        !line.payments.length && !line.carryCents ? (
          <p key={line.currency} className="rounded-xl border border-border px-3 py-2 text-sm text-ink-muted">
            Nothing to send yet. {line.waiting.count} payment{line.waiting.count === 1 ? '' : 's'} ({money(line.waiting.commissionCents, line.currency)} commission)
            {line.waiting.settlesOn ? ` can be listed from ${shortDate(line.waiting.settlesOn)}` : ' not yet 14 days old'}.
          </p>
        ) : (
        <div key={line.currency} className="space-y-2 rounded-xl border border-border p-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="tabular text-2xl font-semibold">{money(line.amountCents, line.currency)}</p>
            {line.payments.length > 0 && (
              <button type="button" className="btn-primary" onClick={() => onMark(line)}>
                Mark as sent
              </button>
            )}
          </div>
          <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
            <div className="rounded-lg bg-ink/5 px-2 py-1.5">
              <dt className="text-[11px] text-ink-faint">Payments</dt>
              <dd className="tabular font-semibold">{line.payments.length}</dd>
            </div>
            <div className="rounded-lg bg-ink/5 px-2 py-1.5">
              <dt className="text-[11px] text-ink-faint">Commission</dt>
              <dd className="tabular font-semibold">{money(line.grossCents, line.currency)}</dd>
            </div>
            <div className="rounded-lg bg-ink/5 px-2 py-1.5">
              <dt className="text-[11px] text-ink-faint">Refunds taken off</dt>
              <dd className="tabular font-semibold">{money(line.deductedCents, line.currency)}</dd>
            </div>
          </dl>
          {line.carryCents > 0 && <p className="text-xs text-warning">{money(line.carryCents, line.currency)} of refunds is still to come off a later bonus.</p>}
          {line.waiting.count > 0 && (
            <p className="text-xs text-ink-faint">
              Not yet 14 days old: {line.waiting.count} payment{line.waiting.count === 1 ? '' : 's'}, {money(line.waiting.commissionCents, line.currency)} commission.
              {line.waiting.settlesOn ? ` The first can be listed from ${shortDate(line.waiting.settlesOn)}.` : ''}
            </p>
          )}
        </div>
        ),
      )}
      {creator.held && (
        <p role="status" className="rounded-xl border border-warning-solid/40 bg-warning-solid/10 px-3 py-2 text-sm text-warning">
          <span className="font-semibold">Held. </span>
          {creatorBonusHoldText(creator.held)}
        </p>
      )}
      {creator.trybe && (
        <p className="text-xs text-ink-faint">
          {creator.trybe.unavailable
            ? `Trybe's own figures unavailable: ${TRYBE_UNAVAILABLE_TEXT[creator.trybe.unavailable]}`
            : `From ${shortDate(creator.trybe.start)} to ${shortDate(creator.trybe.end)} Trybe credits ${creator.trybe.trybeConversions ?? 0} payment${creator.trybe.trybeConversions === 1 ? '' : 's'} (${money(creator.trybe.trybeGmvCents ?? 0, 'USD')} in sales, ${money(creator.trybe.earningsCents ?? 0, 'USD')} earned); the clicks we know explain ${creator.trybe.expectedConversions}${creator.trybe.expectedGmv.length ? ` (${creator.trybe.expectedGmv.map((item) => money(item.cents, item.currency)).join(' + ')})` : ''}.`}
        </p>
      )}
    </li>
  );
}

function MarkDialog({ marking, onClose, onDone }: { marking: Marking; onClose: () => void; onDone: () => void }) {
  const { creator, line } = marking;
  // One id per press of this dialog: a retried request records the same bonus.
  const [requestId] = useState(() => crypto.randomUUID());
  // LP-333: a held bonus is sent only after the developer says they checked it.
  const [checked, setChecked] = useState(false);
  // LP-337: the reminder shows only after a press without the tick, never on opening.
  const [askedToCheck, setAskedToCheck] = useState(false);
  const checkRef = useRef<HTMLInputElement>(null);
  const action = useAction();
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (creator.held && !checked) {
      setAskedToCheck(true);
      checkRef.current?.focus();
      return;
    }
    void action
      .run(
        () =>
          api.post(`/creators/admin/bonuses/sent?today=${todayLocal()}`, {
            creatorId: creator.creatorId,
            currency: line.currency,
            requestId,
            paymentIds: line.payments.map((payment) => payment.id),
            amountCents: line.amountCents,
            ...(creator.held ? { acknowledgeMismatch: true } : {}),
          }),
        { revalidate: false },
      )
      .then((ok) => {
        if (!ok) return;
        onDone();
        onClose();
      });
  };
  const nothing = line.amountCents === 0;
  return (
    <Modal
      open
      onClose={onClose}
      title={`Bonus for ${creator.name}`}
      onSubmit={submit}
      submitLabel={nothing ? 'Mark as settled' : 'I sent it: mark as sent'}
      pending={action.pending}
      error={action.error ?? (creator.held && !checked && askedToCheck ? 'This bonus is held: confirm you checked it first.' : undefined)}
    >
      <p className="tabular text-2xl font-semibold">{money(line.amountCents, line.currency)}</p>
      {creator.held && (
        <div className="space-y-2 rounded-xl border border-warning-solid/40 bg-warning-solid/10 p-3 text-sm">
          <p className="text-warning">{creatorBonusHoldText(creator.held)}</p>
          <label className="flex items-start gap-2">
            <input ref={checkRef} type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-warning-solid" checked={checked} onChange={(event) => setChecked(event.target.checked)} />
            <span>I checked it in Trybe; this amount is still owed.</span>
          </label>
        </div>
      )}
      <p className="text-sm text-ink-muted">
        {nothing
          ? 'Refunds take all of this list: there is nothing to send. Marking it settles these payments so they are not listed again.'
          : `Send this in Trybe first (Send Bonus next to ${creator.name}), in ${line.currency}. Mark it here only once it is sent: these payments are then never listed again.`}
      </p>
      <details className="text-sm">
        <summary className="cursor-pointer text-ink-muted">
          {line.payments.length} payment{line.payments.length === 1 ? '' : 's'}
          {line.deductions.length ? `, ${line.deductions.length} refund${line.deductions.length === 1 ? '' : 's'} taken off` : ''}
        </summary>
        <ul className="mt-2 space-y-1">
          {line.payments.map((payment) => (
            <li key={payment.id} className="flex justify-between gap-3 tabular">
              <span className="text-ink-muted">{shortDate(payment.paidAt)}</span>
              <span>
                {money(payment.amountCents - payment.refundedCents, line.currency)} → {money(payment.commissionCents, line.currency)}
              </span>
            </li>
          ))}
          {line.deductions.map((deduction) => (
            <li key={deduction.id} className="flex justify-between gap-3 tabular text-danger">
              <span>Refund {shortDate(deduction.refundedAt)}</span>
              <span>−{money(deduction.cents, line.currency)}</span>
            </li>
          ))}
        </ul>
      </details>
    </Modal>
  );
}

function RateDialog({ rateBp, onClose, onDone }: { rateBp: number; onClose: () => void; onDone: () => void }) {
  const [value, setValue] = useState(String(rateBp / 100));
  const action = useAction();
  const parsed = Math.round(Number(value) * 100);
  const valid = value.trim() !== '' && Number.isFinite(parsed) && parsed >= 0 && parsed <= 10_000;
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!valid) return;
    void action
      .run(() => api.put('/creators/admin/bonuses/rate', { rateBp: parsed }), { revalidate: false })
      .then((ok) => {
        if (!ok) return;
        onDone();
        onClose();
      });
  };
  return (
    <Modal open onClose={onClose} title="Commission for bonuses" onSubmit={submit} submitLabel="Save" pending={action.pending} error={action.error ?? (valid ? undefined : 'Give a percentage from 0 to 100.')}>
      <p className="text-sm text-ink-muted">The share of each payment a creator is owed when Trybe does not credit it. Bonuses already sent keep the rate they were worked out at.</p>
      <Field label="Commission (%)">
        <Input inputMode="decimal" value={value} onChange={(event) => setValue(event.target.value)} />
      </Field>
    </Modal>
  );
}

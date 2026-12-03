import { mirrorable } from './native-outbox';
import type { OutboxItem } from './offline/types';

const item = (seq: number, extra: Partial<OutboxItem> = {}): OutboxItem =>
  ({ id: `i${seq}`, seq, kind: 'training.set.add', method: 'POST', path: `/training/x/${seq}`, body: { n: seq }, state: 'pending', attempts: 0, nextAttemptAt: 0, createdAt: seq, ...extra }) as OutboxItem;

it('hands the phone the waiting writes in order, up to the first it may not send', () => {
  expect(mirrorable([item(2), item(1), item(3)]).map((write) => write.id)).toEqual(['i1', 'i2', 'i3']);
  // A post draft has its own sender (photos): it and everything after it wait for the app.
  expect(mirrorable([item(1), item(2, { kind: 'social.post' }), item(3)]).map((write) => write.id)).toEqual(['i1']);
  // A refused or held write needs the person; nothing overtakes it.
  expect(mirrorable([item(1, { state: 'conflict' }), item(2)])).toEqual([]);
  expect(mirrorable([item(1)])[0]).toEqual({ id: 'i1', method: 'POST', path: '/training/x/1', body: { n: 1 }, createdAt: 1 });
});

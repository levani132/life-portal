import type { Model } from 'mongoose';
import type { AccessService } from '../access/access.module';
import { SyncHealthService, type SyncHealthDaily } from './sync-health.service';

/** A model that keeps what `bulkWrite` was given. */
function setup() {
  const writes: unknown[][] = [];
  const daily = { bulkWrite: async (ops: unknown[]) => void writes.push(ops) } as unknown as Model<SyncHealthDaily>;
  return { service: new SyncHealthService(daily, {} as AccessService), writes };
}

const incs = (ops: unknown[]) =>
  (ops as { updateOne: { filter: { day: string; metric: string; key: string }; update: { $inc: { count: number } } } }[]).map(
    ({ updateOne }) => `${updateOne.filter.day} ${updateOne.filter.metric}:${updateOne.filter.key}+${updateOne.update.$inc.count}`,
  );

describe('SyncHealthService', () => {
  const now = new Date('2026-12-12T10:00:00Z');

  it('counts a keyed write once per counter', () => {
    const { service, writes } = setup();
    service.record({ replayed: true, refusal: 'STALE_EDIT', age: 'under1m' }, now);
    expect(incs(writes[0])).toEqual(['2026-12-12 writes:all+1', '2026-12-12 replays:all+1', '2026-12-12 refusals:STALE_EDIT+1', '2026-12-12 age:under1m+1']);
  });

  it("adds a device's storage events by their counts, keeping only known events in range (LP-359)", () => {
    const { service, writes } = setup();
    service.recordStorage({ stall: 3, direct: 2, reload: 0, stuckAfterReload: 51, bogus: 4 } as never, now);
    expect(incs(writes[0])).toEqual(['2026-12-12 storage:stall+3', '2026-12-12 storage:direct+2']);
  });

  it('writes nothing when nothing is left to count', () => {
    const { service, writes } = setup();
    service.recordStorage({ stall: 1.5 } as never, now);
    expect(writes).toEqual([]);
  });
});

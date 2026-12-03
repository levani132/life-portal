import { claimHealthPhone, dailyWeights, healthConnectedHere, mealTime } from './native-health';

it("keeps one weigh-in per day, the day's latest, in whole grams", () => {
  const at = (day: number, hour: number) => new Date(2026, 11, day, hour).toISOString();
  expect(
    dailyWeights([
      { id: 'a', at: at(1, 7), grams: 81_234.6 },
      { id: 'b', at: at(1, 21), grams: 81_900.2 },
      { id: 'c', at: at(2, 7), grams: 81_100 },
    ]),
  ).toEqual([
    { day: '2026-12-01', weightGrams: 81_900 },
    { day: '2026-12-02', weightGrams: 81_100 },
  ]);
});

it('leaves out readings a weigh-in cannot hold', () => {
  expect(dailyWeights([{ id: 'x', at: new Date(2026, 11, 1).toISOString(), grams: 5_000 }, { id: 'y', at: 'not a date', grams: 80_000 }])).toEqual([]);
});

describe('mealTime', () => {
  it('uses when it was logged, if that was on its own day', () => {
    const logged = new Date(2026, 11, 3, 9, 15);
    expect(mealTime({ day: '2026-12-03', slot: 'breakfast', createdAt: logged.toISOString() }).getTime()).toBe(logged.getTime());
  });
  it("otherwise the slot's usual hour on its day", () => {
    const later = new Date(2026, 11, 4, 10).toISOString();
    expect(mealTime({ day: '2026-12-03', slot: 'dinner', createdAt: later })).toEqual(new Date(2026, 11, 3, 19));
  });
});

describe('claimHealthPhone (a phone lent to someone else)', () => {
  afterEach(() => localStorage.clear());

  it("deletes the owner's background key when another account, or nobody, is signed in", () => {
    localStorage.setItem('lp.health.backgroundOwner', 'owner');
    localStorage.setItem('lp.health.background:owner', '1');
    claimHealthPhone('owner');
    expect(localStorage.getItem('lp.health.backgroundOwner')).toBe('owner');
    claimHealthPhone('borrower');
    expect(localStorage.getItem('lp.health.backgroundOwner')).toBeNull();
    expect(localStorage.getItem('lp.health.background:owner')).toBeNull();

    localStorage.setItem('lp.health.backgroundOwner', 'owner');
    claimHealthPhone(null);
    expect(localStorage.getItem('lp.health.backgroundOwner')).toBeNull();
  });

  it("never syncs a borrower's account by itself", () => {
    localStorage.setItem('lp.health.synced:owner', String(Date.now()));
    expect(healthConnectedHere('owner')).toBe(true);
    expect(healthConnectedHere('borrower')).toBe(false);
  });
});

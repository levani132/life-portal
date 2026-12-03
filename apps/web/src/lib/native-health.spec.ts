import { dailyWeights } from './native-health';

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

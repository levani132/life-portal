import { trainingCard } from './dashboard.service';

const base = { workoutsThisWeek: 2, secondsThisWeek: 5400, weightUnit: 'kg' as const, daysSinceLast: 1 };

describe("Home's Training card (LP-273)", () => {
  it('shows the day streak as its second figure and the week’s time beside "this week"', () => {
    const card = trainingCard({ ...base, streak: { weeks: 3, days: 7 } });
    expect(card.subtitle).toBe('this week · 1 h 30 min');
    expect(card.stats.map((stat) => [stat.label, stat.value])).toEqual([
      ['Workouts', '2'],
      ['Day streak', '7'],
      ['Last workout', 'yesterday'],
    ]);
  });

  it('keeps the time as a figure when there is no streak to show (a portal’s copy)', () => {
    expect(trainingCard(base).stats[1]).toMatchObject({ label: 'Time', value: '1 h 30 min' });
  });
});

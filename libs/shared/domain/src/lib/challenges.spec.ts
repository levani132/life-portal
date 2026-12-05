import { challengeDayNumber, challengeDays, challengeOutcome, challengeRules, challengeRuleText, challengeTeam, needsNudge, challengeStandings, challengeStatus, dayPoints, dayTick, type ChallengeDayFacts } from './challenges';

const day = (facts: Partial<ChallengeDayFacts>): ChallengeDayFacts => ({ entries: 0, eatenKcal: 0, proteinG: 0, workouts: 0, ...facts });

describe('challenges (spec 057)', () => {
  it('scores each metric against the person’s own targets', () => {
    expect(dayPoints('protein', day({ proteinG: 150, proteinTargetG: 150 }))).toBe(1);
    expect(dayPoints('protein', day({ proteinG: 149, proteinTargetG: 150 }))).toBe(0);
    // No target: no protein day, however much was eaten.
    expect(dayPoints('protein', day({ proteinG: 300 }))).toBe(0);
    expect(dayPoints('onTarget', day({ eatenKcal: 2150, targetKcal: 2000 }))).toBe(1);
    expect(dayPoints('onTarget', day({ eatenKcal: 2300, targetKcal: 2000 }))).toBe(0);
    expect(dayPoints('logging', day({ entries: 3, eatenKcal: 500 }))).toBe(1);
    expect(dayPoints('logging', day({ entries: 1, eatenKcal: 1200 }))).toBe(1);
    expect(dayPoints('logging', day({ entries: 2, eatenKcal: 900 }))).toBe(0);
    expect(dayPoints('workouts', day({ workouts: 2 }))).toBe(2);
    expect(dayPoints('protein', undefined)).toBe(0);
  });

  it('lets the creator set the grams of protein', () => {
    expect(dayPoints('protein', day({ proteinG: 140, proteinTargetG: 180 }), { proteinG: 140 })).toBe(1);
    expect(dayPoints('protein', day({ proteinG: 139 }), { proteinG: 140 })).toBe(0);
  });

  it('counts a deficit day under maintenance and over the floor, on a fully logged day', () => {
    const rules = { deficitKcal: 500, floorKcal: 1500 };
    expect(dayPoints('deficit', day({ entries: 3, eatenKcal: 2000, maintenanceKcal: 2500 }), rules)).toBe(1);
    expect(dayPoints('deficit', day({ entries: 3, eatenKcal: 2100, maintenanceKcal: 2500 }), rules)).toBe(0);
    // Under the creator's floor: not a win, however big the deficit.
    expect(dayPoints('deficit', day({ entries: 3, eatenKcal: 1400, maintenanceKcal: 2500 }), rules)).toBe(0);
    // The floor never goes under 1,200 kcal, even if a rule says so.
    expect(dayPoints('deficit', day({ entries: 3, eatenKcal: 1000, maintenanceKcal: 2500 }), { deficitKcal: 300, floorKcal: 800 })).toBe(0);
    // One snack is not a deficit day, and nothing counts without a maintenance.
    expect(dayPoints('deficit', day({ entries: 1, eatenKcal: 300, maintenanceKcal: 1400 }), { deficitKcal: 200, floorKcal: 200 })).toBe(0);
    expect(dayPoints('deficit', day({ entries: 3, eatenKcal: 1800 }), rules)).toBe(0);
  });

  it('counts a surplus day inside the range', () => {
    const rules = { surplusMinKcal: 200, surplusMaxKcal: 700 };
    expect(dayPoints('surplus', day({ entries: 4, eatenKcal: 2900, maintenanceKcal: 2500 }), rules)).toBe(1);
    expect(dayPoints('surplus', day({ entries: 4, eatenKcal: 2650, maintenanceKcal: 2500 }), rules)).toBe(0);
    expect(dayPoints('surplus', day({ entries: 4, eatenKcal: 3300, maintenanceKcal: 2500 }), rules)).toBe(0);
  });

  it('fills in defaults and refuses rules out of bounds', () => {
    expect(challengeRules('deficit')).toEqual({ deficitKcal: 300, floorKcal: 1200 });
    expect(challengeRules('surplus')).toEqual({ surplusMinKcal: 200, surplusMaxKcal: 700 });
    expect(challengeRules('protein')).toEqual({});
    expect(challengeRules('protein', { proteinG: 150 })).toEqual({ proteinG: 150 });
    expect(challengeRules('logging', { proteinG: 150 })).toEqual({});
    expect(typeof challengeRules('deficit', { floorKcal: 1000 })).toBe('string');
    expect(typeof challengeRules('deficit', { deficitKcal: 1500 })).toBe('string');
    expect(typeof challengeRules('surplus', { surplusMinKcal: 600, surplusMaxKcal: 650 })).toBe('string');
    expect(challengeRuleText('deficit', { deficitKcal: 500, floorKcal: 1500 })).toContain('500 kcal under your maintenance, never under 1,500 kcal');
  });

  it('leaves today open until it is reached, never a miss', () => {
    expect(dayTick(0, '2026-12-04', '2026-12-04')).toBe('open');
    expect(dayTick(1, '2026-12-04', '2026-12-04')).toBe('hit');
    expect(dayTick(0, '2026-12-03', '2026-12-04')).toBe('missed');
  });

  it('knows its days, status and day number', () => {
    expect(challengeDays('2026-12-30', 3)).toEqual(['2026-12-30', '2026-12-31', '2027-01-01']);
    expect(challengeStatus('2026-12-05', '2026-12-11', '2026-12-04')).toBe('upcoming');
    expect(challengeStatus('2026-12-05', '2026-12-11', '2026-12-11')).toBe('running');
    expect(challengeStatus('2026-12-05', '2026-12-11', '2026-12-12')).toBe('finished');
    expect(challengeDayNumber('2026-12-05', '2026-12-11', '2026-12-04')).toBe(0);
    expect(challengeDayNumber('2026-12-05', '2026-12-11', '2026-12-07')).toBe(3);
    expect(challengeDayNumber('2026-12-05', '2026-12-11', '2026-12-20')).toBe(7);
  });

  it('ranks by total, ties sharing a place, with a tick per day so far', () => {
    const days = challengeDays('2026-12-01', 7);
    const facts = (hits: string[]) => new Map(hits.map((hit) => [hit, day({ proteinG: 100, proteinTargetG: 100 })]));
    const rows = challengeStandings('protein', days, '2026-12-03', [
      { userId: 'c', facts: facts(['2026-12-01']) },
      { userId: 'a', facts: facts(['2026-12-01', '2026-12-02']) },
      { userId: 'b', facts: facts(['2026-12-02', '2026-12-03']) },
    ]);
    expect(rows.map((row) => [row.userId, row.total, row.rank])).toEqual([
      ['a', 2, 1],
      ['b', 2, 1],
      ['c', 1, 3],
    ]);
    expect(rows[0].ticks).toEqual(['hit', 'hit', 'open']);
    expect(rows[1].ticks).toEqual(['missed', 'hit', 'hit']);
    // Days after today are not shown yet.
    expect(rows[2].ticks).toHaveLength(3);
  });

  it('puts a survivor out at the first missed day, ranks those still in first, and longest lasting next', () => {
    const days = challengeDays('2026-12-01', 7);
    const hits = (list: string[]) => new Map(list.map((each) => [each, day({ workouts: 1 })]));
    const rows = challengeStandings('workouts', days, '2026-12-04', [
      { userId: 'early', facts: hits(['2026-12-01']) },
      { userId: 'still', facts: hits(['2026-12-01', '2026-12-02', '2026-12-03']) },
      { userId: 'late', facts: hits(['2026-12-01', '2026-12-02', '2026-12-04']) },
    ], {}, 'survival');
    expect(rows.map((row) => [row.userId, row.out, row.total, row.rank])).toEqual([
      ['still', undefined, 3, 1],
      ['late', 3, 2, 2],
      ['early', 2, 1, 3],
    ]);
    // Out on day 3: nothing after it counts or shows.
    expect(rows[1].ticks).toEqual(['hit', 'hit', 'missed']);
    // Today is open for the one still in: the evening nudge is for them only.
    expect(rows[0].ticks.at(-1)).toBe('open');
    expect(needsNudge(rows[0])).toBe(true);
    expect(needsNudge(rows[1])).toBe(false);
  });

  it('closes every day once the challenge is over', () => {
    const days = challengeDays('2026-12-01', 2);
    const [row] = challengeStandings('logging', days, '2026-12-09', [{ userId: 'a', facts: new Map() }], {}, 'survival');
    expect(row.ticks).toEqual(['missed']);
    expect(row.out).toBe(1);
  });

  it('decides finishers and winners for each format', () => {
    const days = challengeDays('2026-12-01', 2);
    const facts = (list: string[]) => new Map(list.map((each) => [each, day({ workouts: 1 })]));
    const members = [
      { userId: 'a', facts: facts(['2026-12-01', '2026-12-02']) },
      { userId: 'b', facts: facts(['2026-12-01']) },
      { userId: 'c', facts: facts([]) },
    ];
    const over = '2026-12-05';
    expect(challengeOutcome('race', challengeStandings('workouts', days, over, members))).toEqual({ finishers: ['a', 'b', 'c'], winners: ['a'] });
    expect(challengeOutcome('survival', challengeStandings('workouts', days, over, members, {}, 'survival'))).toEqual({ finishers: ['a'], winners: ['a'] });
    // Nobody lasted: the last ones out win, nobody finished.
    const gone = members.slice(1);
    expect(challengeOutcome('survival', challengeStandings('workouts', days, over, gone, {}, 'survival'))).toEqual({ finishers: [], winners: ['b'] });
    const team = challengeStandings('workouts', days, over, members, {}, 'team');
    expect(challengeTeam(team, 3)).toEqual({ total: 3, target: 3, reached: true });
    expect(challengeOutcome('team', team, 3).winners).toEqual(['a', 'b', 'c']);
    expect(challengeOutcome('team', team, 4).winners).toEqual([]);
    // A race nobody scored in has no winner.
    expect(challengeOutcome('race', challengeStandings('workouts', days, over, [members[2]])).winners).toEqual([]);
  });
});

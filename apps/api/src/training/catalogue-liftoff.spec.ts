import { catalogueName, rankImportMatches } from '@life-portal/shared-domain';
import { fullCatalogue, seedKeyFor } from './catalogue.seeder';

/**
 * LP-270: the names a Liftoff export uses that once matched nothing. Each must now find the row
 * of the same name first, so an import from Liftoff needs no choosing.
 */
const LIFTOFF = [
  'Dumbbell Lateral Raise',
  'Side Plank',
  'Hanging Knee Raise',
  'V Squat',
  'Dumbbell Bulgarian Split Squat',
  'Machine Chest Fly',
  'Dumbbell Romanian Deadlift',
  'Dumbbell Row',
  'Bulgarian Split Squat',
  'Single Leg Romanian Deadlift',
  'Bodyweight Calf Raise',
  'Half Squat Calf Raise',
  'Sled Leg Press',
  'Machine Row',
  'EZ Bar Preacher Curl',
  'One Arm Machine Reverse Fly',
  "Captain's Chair Knee Raise",
  'Machine High Row',
  'Belt Squat',
];

describe('the catalogue against Liftoff’s names (LP-270)', () => {
  const rows = fullCatalogue().exercises.map((entry) => ({ ...catalogueName(entry), key: seedKeyFor(entry) }));

  it.each(LIFTOFF)('%s matches the row of that name first', (name) => {
    expect(rankImportMatches(name, rows)[0]?.name).toBe(name);
  });

  it('matches Assisted Pull Ups to the pull-up, which takes assistance', () => {
    expect(rankImportMatches('Assisted Pull Ups', rows)[0]?.key).toBe('fedb:Pullups');
  });

  it('keeps every seed key and display name unique', () => {
    expect(new Set(rows.map((row) => row.key)).size).toBe(rows.length);
    expect(new Set(rows.map((row) => row.name)).size).toBe(rows.length);
  });

  it('keeps the dataset name as an alias of a renamed row', () => {
    expect(rows.find((row) => row.key === 'fedb:Butterfly')?.aliases).toEqual(expect.arrayContaining(['Butterfly', 'Pec Deck']));
  });
});

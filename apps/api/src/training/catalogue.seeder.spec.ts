import { Types } from 'mongoose';
import { CATALOGUE_DISPLAY_NAMES, CATALOGUE_EQUIPMENT_SUFFIX } from '@life-portal/shared-domain';
import catalogueFile from './catalogue/free-exercise-db.json';
import { CatalogueSeeder, catalogueRow, type CatalogueFile } from './catalogue.seeder';
import { CatalogueService } from './catalogue.service';
import { FakeModel, fakeMedia } from './fake-model.testing';

const file: CatalogueFile = {
  version: 1,
  source: 'test',
  exercises: [
    { id: 'Barbell_Squat', name: 'Barbell Squat', force: 'push', level: 'beginner', mechanic: 'compound', equipment: 'barbell', primaryMuscles: ['quadriceps'], secondaryMuscles: ['glutes', 'quadriceps'], category: 'strength' },
    { id: 'Plank', name: 'Plank', force: 'static', level: 'beginner', mechanic: null, equipment: 'body only', primaryMuscles: ['abdominals'], secondaryMuscles: [], category: 'strength' },
  ],
};

describe('CatalogueSeeder', () => {
  it('upserts once, then skips on the next boot', async () => {
    const exercises = new FakeModel();
    const seeder = new CatalogueSeeder(exercises as never);
    expect(await seeder.seed(file)).toEqual({ upserted: 2, skipped: false });
    expect(await seeder.seed(file)).toEqual({ upserted: 0, skipped: true });
    expect(exercises.docs).toHaveLength(2);
    expect(exercises.docs[0]).toMatchObject({ seedKey: 'fedb:Barbell_Squat', archived: false, measure: 'weight_reps' });
  });

  it('never touches a person’s own exercises', async () => {
    const exercises = new FakeModel();
    const own = { _id: new Types.ObjectId(), userId: 'u', name: 'Barbell Squat', archived: false };
    exercises.docs.push({ ...own });
    await new CatalogueSeeder(exercises as never).seed(file);
    expect(exercises.docs.find((doc) => doc['userId'] === 'u')).toEqual(own);
  });

  it('re-applies a newer catalogue version over existing rows', async () => {
    const exercises = new FakeModel();
    const seeder = new CatalogueSeeder(exercises as never);
    await seeder.seed(file);
    const renamed: CatalogueFile = { ...file, version: 2, exercises: [{ ...file.exercises[0], name: 'Back Squat' }, file.exercises[1]] };
    await seeder.seed(renamed);
    expect(exercises.docs).toHaveLength(2);
    expect(exercises.docs[0]).toMatchObject({ name: 'Back Squat', seedVersion: 2 });
  });

  it('moves weighted pull-ups and dips to body weight in catalogue v2, keeping the row (#5)', async () => {
    const exercises = new FakeModel();
    const seeder = new CatalogueSeeder(exercises as never);
    const pull = { id: 'Weighted_Pull_Ups', name: 'Weighted Pull Ups', force: 'pull', level: 'intermediate', mechanic: 'compound', equipment: 'other', primaryMuscles: ['lats'], secondaryMuscles: [], category: 'strength' };
    const sled = { ...pull, id: 'Sled_Row', name: 'Sled Row' };
    // A row as version 1 wrote it.
    exercises.docs.push({ _id: new Types.ObjectId(), seedKey: 'fedb:Weighted_Pull_Ups', seedVersion: 1, measure: 'weight_reps', archived: false });
    const id = exercises.docs[0]['_id'];
    await seeder.seed({ version: 2, source: 'test', exercises: [pull, sled] });
    expect(exercises.docs.find((doc) => doc['seedKey'] === 'fedb:Weighted_Pull_Ups')).toMatchObject({ _id: id, measure: 'bodyweight_reps', seedVersion: 2 });
    expect(exercises.docs.find((doc) => doc['seedKey'] === 'fedb:Sled_Row')).toMatchObject({ measure: 'weight_reps' });
    expect((catalogueFile as CatalogueFile).version).toBeGreaterThanOrEqual(2);
  });

  it('renames machine rows whose names hide the equipment in catalogue v3, keeping the row and history (#14)', async () => {
    const exercises = new FakeModel();
    const seeder = new CatalogueSeeder(exercises as never);
    const butterfly = { id: 'Leg_Extensions', name: 'Leg Extensions', force: 'push', level: 'beginner', mechanic: 'isolation', equipment: 'machine', primaryMuscles: ['quadriceps'], secondaryMuscles: [], category: 'strength' };
    exercises.docs.push({ _id: new Types.ObjectId(), seedKey: 'fedb:Leg_Extensions', seedVersion: 2, name: 'Leg Extensions', aliases: [], archived: false });
    const id = exercises.docs[0]['_id'];
    await seeder.seed({ version: 3, source: 'test', exercises: [butterfly] });
    expect(exercises.docs[0]).toMatchObject({ _id: id, name: 'Leg Extensions (Machine)', aliases: ['Leg Extensions'], searchName: 'leg extensions machine | leg extensions' });
    // Idempotent: a second boot writes nothing.
    expect(await seeder.seed({ version: 3, source: 'test', exercises: [butterfly] })).toEqual({ upserted: 0, skipped: true });
    // The ids the rename list names all exist in the vendored file, and its version moved past 2.
    const ids = new Set((catalogueFile as CatalogueFile).exercises.map((e) => e.id));
    for (const listed of Object.keys(CATALOGUE_EQUIPMENT_SUFFIX)) expect(ids.has(listed)).toBe(true);
    expect((catalogueFile as CatalogueFile).version).toBeGreaterThanOrEqual(3);
  });

  it('keeps a name the admin chose when the file changes, and keys Life Portal rows lp: (LP-270)', async () => {
    const exercises = new FakeModel();
    const seeder = new CatalogueSeeder(exercises as never);
    const entry = (catalogueFile as CatalogueFile).exercises.find((e) => e.id === 'Butterfly');
    if (!entry) throw new Error('Butterfly is missing from the vendored catalogue');
    const own = { ...entry, id: 'Belt_Squat', name: 'Belt Squat', origin: 'life-portal' as const };
    exercises.docs.push({ _id: new Types.ObjectId(), seedKey: 'fedb:Butterfly', seedVersion: 4, name: 'Pec Fly', aliases: ['Machine Chest Fly'], searchName: 'pec fly | machine chest fly', renamedAt: new Date(), archived: false });
    await seeder.seed({ version: 5, source: 'test', exercises: [entry, own] });
    expect(exercises.docs[0]).toMatchObject({ name: 'Pec Fly', aliases: ['Machine Chest Fly'], seedVersion: 5 });
    expect(exercises.docs.find((doc) => doc['seedKey'] === 'lp:Belt_Squat')).toMatchObject({ name: 'Belt Squat' });
  });

  it('renames the selectorised chest press in catalogue v4, keeping the row, its id and its rank key (#23)', async () => {
    const exercises = new FakeModel();
    const seeder = new CatalogueSeeder(exercises as never);
    const entry = (catalogueFile as CatalogueFile).exercises.find((e) => e.id === 'Machine_Bench_Press');
    if (!entry) throw new Error('Machine_Bench_Press is missing from the vendored catalogue');
    exercises.docs.push({ _id: new Types.ObjectId(), seedKey: 'fedb:Machine_Bench_Press', seedVersion: 3, name: 'Machine Bench Press', aliases: [], archived: false });
    const id = exercises.docs[0]['_id'];
    await seeder.seed({ version: 4, source: 'test', exercises: [entry] });
    expect(exercises.docs).toHaveLength(1);
    expect(exercises.docs[0]).toMatchObject({
      _id: id,
      seedKey: 'fedb:Machine_Bench_Press',
      name: 'Seated Chest Press (Machine)',
      equipmentType: 'machine',
      aliases: ['Machine Bench Press', 'Machine Chest Press', 'Chest Press Machine', 'Selectorized Chest Press'],
    });
    expect((catalogueFile as CatalogueFile).version).toBeGreaterThanOrEqual(4);
    for (const listed of Object.keys(CATALOGUE_DISPLAY_NAMES)) {
      expect((catalogueFile as CatalogueFile).exercises.some((e) => e.id === listed)).toBe(true);
    }
  });

  it('keeps facts only and drops duplicated muscles', () => {
    const row = catalogueRow(file.exercises[0], 1);
    expect(row).not.toHaveProperty('instructions');
    expect(row).not.toHaveProperty('image');
    expect(row.secondaryMuscles).toEqual(['glutes']);
    expect(catalogueRow(file.exercises[1], 1).measure).toBe('duration');
  });

  it('ships a vendored file with at least 500 exercises, unique ids and no prose or images', () => {
    const vendored = catalogueFile as CatalogueFile;
    expect(vendored.exercises.length).toBeGreaterThanOrEqual(500);
    expect(new Set(vendored.exercises.map((e) => e.id)).size).toBe(vendored.exercises.length);
    for (const entry of vendored.exercises) {
      expect(entry).not.toHaveProperty('instructions');
      expect(entry).not.toHaveProperty('images');
    }
  });
});

describe('CatalogueService', () => {
  it('lists shared and own rows only, by normalised name', async () => {
    const exercises = new FakeModel();
    await new CatalogueSeeder(exercises as never).seed(file);
    exercises.docs.push(
      { _id: new Types.ObjectId(), userId: 'me', name: 'My squat machine', searchName: 'my squat machine', primaryMuscles: ['quadriceps'], equipmentType: 'machine', measure: 'weight_reps', archived: false },
      { _id: new Types.ObjectId(), userId: 'them', name: 'Their squat', searchName: 'their squat', primaryMuscles: ['quadriceps'], equipmentType: 'machine', measure: 'weight_reps', archived: false },
      { _id: new Types.ObjectId(), userId: 'me', name: 'Old squat', searchName: 'old squat', primaryMuscles: ['quadriceps'], equipmentType: 'machine', measure: 'weight_reps', archived: true },
    );
    const service = new CatalogueService(exercises as never, new FakeModel() as never, new FakeModel() as never, fakeMedia() as never);
    const found = await service.list('me', { q: 'SQUAT' });
    expect(found.map((e) => [e.name, e.isOwn])).toEqual([
      ['Barbell Squat', false],
      ['My squat machine', true],
    ]);
    const shared = await service.get('me', found[0].id);
    expect(shared.attribution?.url).toContain('free-exercise-db');
  });
});

import { ForbiddenException } from '@nestjs/common';
import { Types } from 'mongoose';
import { CatalogueAdminService } from './catalogue-admin';
import { FakeModel } from './fake-model.testing';

const DEV = 'dev';
const access = { requireDeveloper: (id: string) => { if (id !== DEV) throw new ForbiddenException(); } };

function fixture() {
  const exercises = new FakeModel();
  const shared = { _id: new Types.ObjectId(), seedKey: 'fedb:Butterfly', name: 'Butterfly (Machine)', aliases: ['Butterfly'], searchName: 'butterfly machine | butterfly', equipmentType: 'machine', archived: false };
  const own = { _id: new Types.ObjectId(), userId: 'u', name: 'My Fly', aliases: [], searchName: 'my fly', equipmentType: 'machine', archived: false };
  exercises.docs.push({ ...shared }, { ...own });
  return { exercises, shared, own, service: new CatalogueAdminService(exercises as never, access as never) };
}

describe('CatalogueAdminService (LP-270)', () => {
  it('is the developer’s alone', async () => {
    const f = fixture();
    await expect(f.service.list('someone')).rejects.toThrow(ForbiddenException);
    await expect(f.service.rename('someone', String(f.shared._id), { name: 'X Fly', aliases: [] })).rejects.toThrow(ForbiddenException);
  });

  it('lists shared rows only', async () => {
    const f = fixture();
    expect((await f.service.list(DEV)).map((row) => row.name)).toEqual(['Butterfly (Machine)']);
  });

  it('renames, keeps the old name as an alias and marks the row so the seeder keeps it', async () => {
    const f = fixture();
    const row = await f.service.rename(DEV, String(f.shared._id), { name: 'Machine Chest Fly', aliases: ['Pec Deck', 'butterfly'] });
    expect(row).toMatchObject({ name: 'Machine Chest Fly', aliases: ['Pec Deck', 'butterfly', 'Butterfly (Machine)'] });
    expect(f.exercises.docs[0]).toMatchObject({ name: 'Machine Chest Fly', searchName: expect.stringContaining('pec deck') });
    expect(f.exercises.docs[0]['renamedAt']).toBeInstanceOf(Date);
  });

  it('never renames a person’s own exercise', async () => {
    const f = fixture();
    await expect(f.service.rename(DEV, String(f.own._id), { name: 'Their Fly', aliases: [] })).rejects.toThrow('No such catalogue exercise.');
  });
});

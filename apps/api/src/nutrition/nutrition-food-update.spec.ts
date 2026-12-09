import { Types } from 'mongoose';
import { NutritionService } from './nutrition.service';

/** LP-306: editing only a food's fibre (or sugar, saturated fat, sodium) is an edit. */
function fixture(entryMode: 'per_100' | 'per_serving' = 'per_100') {
  const id = new Types.ObjectId();
  const stored = {
    _id: id,
    name: 'Buckwheat, cooked',
    servingSize: 200,
    entryMode,
    energyKcalPer100: 92,
    proteinMgPer100: 3_400,
    fatMgPer100: 600,
    carbMgPer100: 19_900,
  };
  const row = { ...stored, toJSON: () => ({ ...stored, id: String(id) }) };
  const foods = {
    findOne: jest.fn(() => ({
      select: () => ({ lean: async () => ({}) }),
      then: (resolve: (v: unknown) => void) => resolve(row),
    })),
    findOneAndUpdate: jest.fn().mockResolvedValue({ toJSON: () => ({ id: String(id), name: stored.name }) }),
  };
  const service = new NutritionService(
    {} as never,
    {} as never,
    foods as never,
    {} as never,
    {} as never,
    { findOne: jest.fn().mockReturnValue({ lean: async () => null }) } as never,
    {} as never,
    {} as never,
    {} as never,
    {} as never,
    { signKey: jest.fn(), deleteKey: jest.fn() } as never,
  );
  (service as unknown as { ensurePrivateSharing: () => Promise<void> }).ensurePrivateSharing = async () => undefined;
  const set = () => (foods.findOneAndUpdate.mock.calls[0] as unknown[])[1] as { $set: Record<string, unknown> };
  return { id: String(id), service, set };
}

describe('updating a food', () => {
  it('saves fibre sent on its own, and keeps the other numbers', async () => {
    const f = fixture();
    await f.service.updateFood('u', f.id, { fibreMg: 2_700 } as never);
    expect(f.set().$set).toMatchObject({ fibreMgPer100: 2_700, energyKcalPer100: 92, proteinMgPer100: 3_400, fatMgPer100: 600, carbMgPer100: 19_900 });
  });

  it('reads fibre in the food\'s own basis when it is entered per serving', async () => {
    const f = fixture('per_serving');
    await f.service.updateFood('u', f.id, { fibreMg: 5_400 } as never);
    expect(f.set().$set).toMatchObject({ fibreMgPer100: 2_700, energyKcalPer100: 92 });
  });

  it('saves sugar, saturated fat and sodium on their own', async () => {
    const f = fixture();
    await f.service.updateFood('u', f.id, { sugarMg: 400, satFatMg: 100, sodiumMg: 5 } as never);
    expect(f.set().$set).toMatchObject({ sugarMgPer100: 400, satFatMgPer100: 100, sodiumMgPer100: 5, carbMgPer100: 19_900 });
  });

  it('leaves the numbers alone when none is sent', async () => {
    const f = fixture();
    await f.service.updateFood('u', f.id, { name: 'Buckwheat' } as never);
    expect(f.set().$set).not.toHaveProperty('energyKcalPer100');
    expect(f.set().$set).not.toHaveProperty('fibreMgPer100');
  });
});

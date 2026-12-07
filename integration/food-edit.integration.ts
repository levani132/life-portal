/**
 * LP-226: editing some of a food's four numbers keeps the others. It used to set them to 0, so an
 * assistant asked to fix the calories wiped the macros.
 */
import { startApi, type TestApi } from './harness';

let api: TestApi;
beforeAll(async () => {
  api = await startApi();
});
afterAll(() => api?.close());

type Food = { id: string; energyKcalPer100: number; proteinMgPer100: number; carbMgPer100: number; fatMgPer100: number; fibreMgPer100?: number };

describe('editing a food’s numbers', () => {
  it('changes only the numbers sent', async () => {
    const ana = await api.account('ana');
    const made = await api.call<Food>(ana, 'POST', '/nutrition/foods', {
      name: 'Oat bar', unit: 'g', servingSize: 100, entryMode: 'per_100',
      energyKcal: 370, proteinMg: 13_500, carbMg: 60_000, fatMg: 7_000, fibreMg: 9_000,
    });
    expect(made.status).toBeLessThan(300);

    const edited = await api.call<Food>(ana, 'PATCH', `/nutrition/foods/${made.body.id}`, { energyKcal: 400 });
    expect(edited.status).toBe(200);
    expect(edited.body).toMatchObject({ energyKcalPer100: 400, proteinMgPer100: 13_500, carbMgPer100: 60_000, fatMgPer100: 7_000, fibreMgPer100: 9_000 });
  });

  it('reads a number sent for a per-serving food per serving', async () => {
    const ana = await api.account('ana');
    const made = await api.call<Food>(ana, 'POST', '/nutrition/foods', {
      name: 'Protein bar', unit: 'g', servingSize: 50, entryMode: 'per_serving',
      energyKcal: 200, proteinMg: 20_000, carbMg: 20_000, fatMg: 6_000,
    });
    const edited = await api.call<Food>(ana, 'PATCH', `/nutrition/foods/${made.body.id}`, { proteinMg: 25_000 });
    expect(edited.body).toMatchObject({ energyKcalPer100: 400, proteinMgPer100: 50_000, carbMgPer100: 40_000, fatMgPer100: 12_000 });
  });
});

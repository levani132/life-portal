/**
 * Spec 050: the world food catalogue through the real API and Mongo. Open Food Facts is stubbed:
 * what a search or a scan returns is kept, so the next person finds it without asking again;
 * adding one makes the person's own food once; the stats and the USDA import are the developer's.
 */
import type { BarcodeLookupResponse, FoodLookupResponse, FoodLookupResult, FoodWithUsage, WorldFoodStats } from '@life-portal/shared-types';
import { CONFIG } from '../apps/api/src/config/configuration';
import { MediaService } from '../apps/api/src/media/media.service';
import { OpenFoodFactsProvider } from '../apps/api/src/nutrition/openfoodfacts.provider';
import { startApi, type TestApi } from './harness';

let api: TestApi;
beforeAll(async () => {
  api = await startApi();
});
afterAll(() => api?.close());

const product = (code: string, name: string, extra: Partial<FoodLookupResult> = {}): FoodLookupResult => ({
  code,
  name,
  brand: 'Sante',
  unit: 'g',
  servingSize: 40,
  energyKcalPer100: 380,
  proteinMgPer100: 12000,
  fatMgPer100: 8000,
  carbMgPer100: 60000,
  attribution: `Source: Open Food Facts (ODbL). https://world.openfoodfacts.org/product/${code}`,
  ...extra,
});

describe('the world food catalogue', () => {
  it('keeps what Open Food Facts returns, answers from it next time, and adds a food once', async () => {
    const off = api.app.get(OpenFoodFactsProvider);
    let searches = 0;
    let scans = 0;
    off.search = async () => {
      searches += 1;
      return { available: true, results: [product('5900617002846', 'Granola crunchy'), product('5900617000001', 'Granola no kcal', { energyKcalPer100: undefined })] };
    };
    off.byBarcode = async (code: string) => {
      scans += 1;
      return { available: true, result: product(code, 'Muesli fruit') };
    };

    const ana = await api.account('ana');
    const ben = await api.account('ben');
    const first = (await api.call<FoodLookupResponse>(ana, 'GET', '/nutrition/foods/lookup?q=granola')).body;
    expect(searches).toBe(1);
    // A product with no calorie figure is not kept, and nothing in it is an account.
    expect(first.results.map((row) => row.name)).toEqual(['Granola crunchy']);
    const worldId = first.results[0].worldId!;
    expect(worldId).toMatch(/^[0-9a-f]{24}$/);
    const row = await api.db.collection('world_foods').findOne({ ref: '5900617002846' });
    expect(row).toMatchObject({ source: 'off', barcode: '5900617002846', uses: 0 });
    expect(row).not.toHaveProperty('userId');

    // Another person finds it by the start of a word, from the catalogue.
    off.search = async () => {
      searches += 1;
      return { available: true, results: [] };
    };
    const second = (await api.call<FoodLookupResponse>(ben, 'GET', '/nutrition/foods/lookup?q=granol%20crun')).body;
    expect(second.results[0]).toMatchObject({ worldId, name: 'Granola crunchy', worldSource: 'off' });

    // Adding makes the person's own food, once.
    const added = await api.call<FoodWithUsage>(ana, 'POST', `/nutrition/foods/world/${worldId}`);
    expect(added.status).toBe(201);
    expect(added.body).toMatchObject({ userId: ana.id, name: 'Granola crunchy', source: 'openfoodfacts', sourceRef: '5900617002846', energyKcalPer100: 380, servingSize: 40 });
    expect(added.body.perServing.energyKcal).toBe(152);
    expect(added.body.attribution?.url).toContain('openfoodfacts.org');
    const again = await api.call<FoodWithUsage>(ana, 'POST', `/nutrition/foods/world/${worldId}`);
    expect(again.body.id).toBe(added.body.id);
    expect((await api.db.collection('world_foods').findOne({ ref: '5900617002846' }))?.['uses']).toBe(1);
    expect((await api.call(ana, 'POST', '/nutrition/foods/world/000000000000000000000000')).status).toBe(404);

    // A scan asks Open Food Facts once; the second scan is answered by the catalogue.
    const scanned = (await api.call<BarcodeLookupResponse>(ben, 'GET', '/nutrition/foods/lookup/barcode/4000000000017')).body;
    expect(scanned.result).toMatchObject({ name: 'Muesli fruit', worldId: expect.any(String) });
    await api.call(ana, 'GET', '/nutrition/foods/lookup/barcode/4000000000017');
    expect(scans).toBe(1);
    // The barcode import still works, through the catalogue.
    const imported = await api.call<FoodWithUsage>(ana, 'POST', '/nutrition/foods/import', { code: '4000000000017' });
    expect(imported.body).toMatchObject({ name: 'Muesli fruit', barcode: '4000000000017' });
  });

  it('keeps a product photo once, shows only our signed copy, and gives the added food its own', async () => {
    const off = api.app.get(OpenFoodFactsProvider);
    const media = api.app.get(MediaService);
    const fetched: string[] = [];
    media.storeWorldFoodPhoto = async (worldId: string, url: string) => {
      fetched.push(url);
      return { key: `world-foods/${worldId}.jpg`, width: 200, height: 260 };
    };
    media.signKey = async (key: string) => `https://signed.test/${key}`;
    media.copyStored = async (_from: string, prefix: string) => `${prefix}copy.jpg`;
    off.search = async () => ({
      available: true,
      results: [product('7622210449283', 'Photo biscuits', { imageUrl: 'https://images.openfoodfacts.org/images/products/762/221/044/9283/front_en.small.jpg' })],
    });

    const ana = await api.account('photo');
    const found = (await api.call<FoodLookupResponse>(ana, 'GET', '/nutrition/foods/lookup?q=photo%20biscuits')).body.results[0];
    expect(found.imageUrl).toMatch(/^https:\/\/signed\.test\/world-foods\//);
    expect(JSON.stringify(found)).not.toContain('openfoodfacts.org/images');
    // Asked once: the next search reads the kept copy.
    await api.call(ana, 'GET', '/nutrition/foods/lookup?q=photo%20biscuits');
    expect(fetched).toHaveLength(1);

    const added = (await api.call<FoodWithUsage>(ana, 'POST', `/nutrition/foods/world/${found.worldId}`)).body;
    expect(added.image?.url).toMatch(new RegExp(`^https://signed\\.test/foods/${ana.id}/`));
  });

  it('shows the catalogue and starts the USDA import for the developer only', async () => {
    const owner = await api.account('owner');
    const stranger = await api.account('stranger');
    api.app.get<{ developerUserId?: string }>(CONFIG).developerUserId = owner.id;
    expect((await api.call(stranger, 'GET', '/nutrition/world/stats')).status).toBe(403);
    expect((await api.call(stranger, 'POST', '/nutrition/world/usda')).status).toBe(403);
    const stats = (await api.call<WorldFoodStats>(owner, 'GET', '/nutrition/world/stats')).body;
    expect(stats.bySource.off).toBeGreaterThanOrEqual(2);
    expect(stats.used).toBeGreaterThanOrEqual(1);
    expect(stats.usda).toMatchObject({ status: 'idle', keySet: false });
  });
});

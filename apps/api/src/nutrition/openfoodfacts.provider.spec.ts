import { OpenFoodFactsProvider } from './openfoodfacts.provider';
import type { AppConfig } from '../config/configuration';

function provider() {
  return new OpenFoodFactsProvider({ offUserAgent: 'LifePortalTest/1.0' } as AppConfig);
}

function answer(status: number, body: unknown = {}) {
  return jest.spyOn(global, 'fetch').mockResolvedValue(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }));
}

describe('OpenFoodFactsProvider.byBarcode', () => {
  afterEach(() => jest.restoreAllMocks());

  it('reads a 404 as "not in the database", not as a failure (LP-229)', async () => {
    answer(404, { status: 0, status_verbose: 'product not found' });
    const off = provider();
    await expect(off.byBarcode('2998712345671')).resolves.toEqual({ available: true });
    expect(off.status).toEqual({ available: true });
  });

  it('still reports a real failure', async () => {
    answer(503);
    const off = provider();
    const result = await off.byBarcode('2998712345671');
    expect(result.available).toBe(false);
    expect(result.reason).toContain('503');
    expect(off.status.available).toBe(false);
  });

  it('maps a product that is found', async () => {
    answer(200, { status: 1, product: { code: '5701234567890', product_name: 'Skyr', brands: 'xx:arla', nutriments: { 'energy-kcal_100g': 63, proteins_100g: 11 } } });
    const result = await provider().byBarcode('5701234567890');
    expect(result).toMatchObject({ available: true, result: { name: 'Skyr', brand: 'Arla', energyKcalPer100: 63, proteinMgPer100: 11000 } });
  });

  it('finds a product named only in Georgian (LP-302)', async () => {
    answer(200, { status: 1, product: { code: '4860100000000', product_name: '', product_name_ka: 'ჩიფსი კლასიკური', brands: 'Frixx', nutriments: { 'energy-kcal_100g': 516, fat_100g: 32 } } });
    const result = await provider().byBarcode('4860100000000');
    expect(result).toMatchObject({ available: true, result: { name: 'ჩიფსი კლასიკური', brand: 'Frixx', energyKcalPer100: 516, fatMgPer100: 32000 } });
  });

  it('falls back to the brand when the product has no name at all (LP-302)', async () => {
    answer(200, { status: 1, product: { code: '4860100000001', brands: 'Frixx', nutriments: { 'energy-kcal_100g': 516 } } });
    const result = await provider().byBarcode('4860100000001');
    expect(result).toMatchObject({ available: true, result: { name: 'Frixx', brand: 'Frixx' } });
  });

  it('reads a name given per language as an object', async () => {
    answer(200, { status: 1, product: { code: '4860100000002', product_name: { ka: 'ჩიფსი' }, nutriments: { 'energy-kcal_100g': 516 } } });
    const result = await provider().byBarcode('4860100000002');
    expect(result.result?.name).toBe('ჩიფსი');
  });
});

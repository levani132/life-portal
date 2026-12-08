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
});

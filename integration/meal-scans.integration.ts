/**
 * LP-80: every meal photo is kept as a scan: the photo and its thumbnail for 90 days in the
 * person's private storage, the result until deleted. Storage and the AI are stubbed.
 */
import type { MealGuess, MealScan, MealScansPage } from '@life-portal/shared-types';
import { CONFIG } from '../apps/api/src/config/configuration';
import { MealGuessService, type MealGuesser } from '../apps/api/src/nutrition/meal-guess';
import { MealScansService } from '../apps/api/src/nutrition/meal-scans';
import { StorageService } from '../apps/api/src/storage/storage.module';
import { startApi, type TestApi } from './harness';

let api: TestApi;
const files = new Map<string, Uint8Array>();

beforeAll(async () => {
  api = await startApi();
  Object.assign(api.app.get(CONFIG), { anthropicApiKey: 'test-key' });
  const storage = api.app.get(StorageService);
  Object.defineProperty(storage, 'configured', { get: () => true, configurable: true });
  storage.write = async (key, _type, bytes) => {
    files.set(key, bytes);
  };
  storage.delete = async (key) => files.delete(key) || true;
  storage.presignGet = async (key) => `https://files.test/${key}?signed`;
  storage.read = async (key) => files.get(key) ?? null;
  const guesser = api.app.get(MealGuessService).guesser('anthropic') as MealGuesser & { available: boolean };
  Object.defineProperty(guesser, 'available', { value: true, configurable: true });
  guesser.guess = async (_model, photos) => ({
    items: [
      { name: photos.length > 1 ? 'Khinkali' : 'Dumplings', searchTerm: 'dumplings', amount: 400, unit: 'g', confidence: 0.7, per100: { energyKcal: 200, proteinMg: 9000, carbMg: 25000, fatMg: 8000 } },
      { name: 'Tomato sauce', searchTerm: 'tomato sauce', amount: 30, unit: 'g', confidence: 0.4, per100: { energyKcal: 80, proteinMg: 1000, carbMg: 12000, fatMg: 3000 } },
    ],
    usage: { inputTokens: 1500, outputTokens: 300, costMicros: 300, ms: 700 },
  });
});
afterAll(() => api?.close());

function jpeg(width = 640, height = 480): string {
  const sof = [0xff, 0xc0, 0x00, 0x0b, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff, 0x01, 0x01, 0x11, 0x00];
  return Buffer.from([0xff, 0xd8, ...sof, 0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0x00, 0xff, 0xd9]).toString('base64');
}

describe('scans', () => {
  it('keeps each meal photo with its result, updates it after answers, and records what was logged', async () => {
    const ana = await api.account('ana');
    const guess = (await api.call<MealGuess>(ana, 'POST', '/nutrition/meal-guess?today=2026-12-01', { photo: jpeg(), thumb: jpeg(256, 192), consent: true })).body;
    expect(guess.scanId).toMatch(/^[0-9a-f]{24}$/);
    expect([...files.keys()].sort()).toEqual([`scans/${ana.id}/${guess.scanId}-t.jpg`, `scans/${ana.id}/${guess.scanId}.jpg`]);

    const page = (await api.call<MealScansPage>(ana, 'GET', '/nutrition/meal-scans')).body;
    expect(page.scans).toHaveLength(1);
    expect(page.scans[0]).toMatchObject({
      id: guess.scanId,
      day: '2026-12-01',
      status: 'open',
      photoUntil: '2027-03-01',
      thumbUrl: `https://files.test/scans/${ana.id}/${guess.scanId}-t.jpg?signed`,
      items: [{ name: 'Dumplings', amount: 400, kind: 'estimate', energyKcal: 800, proteinMg: 36000 }, { name: 'Tomato sauce' }],
    });

    // Answering corrects the scan, keeping the person's words.
    await api.call(ana, 'POST', '/nutrition/meal-guess/answer?today=2026-12-01', {
      photo: jpeg(), extraPhoto: jpeg(), scanId: guess.scanId, consent: true,
      earlier: [{ name: 'Dumplings', amount: 400, unit: 'g' }],
      answers: [{ question: 'What are these?', answer: 'khinkali' }],
    });
    const corrected = (await api.call<MealScan>(ana, 'GET', `/nutrition/meal-scans/${guess.scanId}`)).body;
    expect(corrected).toMatchObject({ items: [{ name: 'Khinkali' }, { name: 'Tomato sauce' }], answers: ['khinkali'], photoUrl: expect.stringContaining('.jpg?signed') });

    const logged = (await api.call<MealScan>(ana, 'POST', `/nutrition/meal-scans/${guess.scanId}/logged`, { items: [0], entryIds: ['6b0000000000000000000001'] })).body;
    expect(logged.status).toBe('logged');
    expect(logged.items[0].logged).toBe(true);
    expect(logged.items[1].logged).toBeUndefined();

    // Nobody else can see or delete it.
    const bo = await api.account('bo');
    expect((await api.call(bo, 'GET', `/nutrition/meal-scans/${guess.scanId}`)).status).toBe(404);
    expect((await api.call(bo, 'DELETE', `/nutrition/meal-scans/${guess.scanId}`)).status).toBe(404);
    expect((await api.call<MealScansPage>(bo, 'GET', '/nutrition/meal-scans')).body.scans).toEqual([]);
  });

  it('deletes the photo after 90 days but keeps the result; deleting a scan or the account removes its files', async () => {
    const cy = await api.account('cy');
    const first = (await api.call<MealGuess>(cy, 'POST', '/nutrition/meal-guess?today=2026-12-02', { photo: jpeg(), thumb: jpeg(256, 192), consent: true })).body;
    const second = (await api.call<MealGuess>(cy, 'POST', '/nutrition/meal-guess?today=2026-12-02', { photo: jpeg(), consent: true })).body;
    const mine = () => [...files.keys()].filter((key) => key.startsWith(`scans/${cy.id}/`));
    expect(mine()).toHaveLength(3);

    const scans = api.app.get(MealScansService);
    // Kept through the 90th day (2027-03-02), deleted the day after.
    await scans.expirePhotos('2027-03-02');
    expect(mine()).toHaveLength(3);
    expect(await scans.expirePhotos('2027-03-03')).toBeGreaterThanOrEqual(2);
    expect(mine()).toHaveLength(0);
    const kept = (await api.call<MealScan>(cy, 'GET', `/nutrition/meal-scans/${first.scanId}`)).body;
    expect(kept.items).toHaveLength(2);
    expect(kept).not.toHaveProperty('photoUrl');
    expect(kept).not.toHaveProperty('photoUntil');

    const third = (await api.call<MealGuess>(cy, 'POST', '/nutrition/meal-guess?today=2026-12-03', { photo: jpeg(), consent: true })).body;
    expect((await api.call(cy, 'DELETE', `/nutrition/meal-scans/${second.scanId}`)).status).toBe(204);
    expect(mine()).toEqual([`scans/${cy.id}/${third.scanId}.jpg`]);
    await api.db.collection('users').updateOne({ email: cy.email }, { $unset: { passwordHash: 1 } });
    expect((await api.call(cy, 'POST', '/account/delete', { confirmEmail: cy.email })).status).toBe(200);
    expect(mine()).toEqual([]);
    expect(await api.db.collection('meal_scans').countDocuments({ userId: cy.id })).toBe(0);
  });
});

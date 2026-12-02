/**
 * Spec 055: progress photos through the real API and Mongo, storage stubbed. Consent first; free
 * has one slot a day with no angle; Plus chooses angles, puts one photo per angle a day, and gives
 * the earlier single-slot photos an angle. Private to the owner; gone with the photo.
 */
import type { ProgressPhoto, ProgressPhotosView } from '@life-portal/shared-types';
import { AiCoreService } from '../apps/api/src/ai/ai-core';
import { StorageService } from '../apps/api/src/storage/storage.module';
import { startApi, type TestApi } from './harness';

let api: TestApi;
const files = new Map<string, Uint8Array>();
const TODAY = '2026-12-02';

beforeAll(async () => {
  api = await startApi();
  const storage = api.app.get(StorageService);
  Object.defineProperty(storage, 'configured', { get: () => true, configurable: true });
  storage.write = async (key, _type, bytes) => {
    files.set(key, bytes);
  };
  storage.delete = async (key) => files.delete(key) || true;
  storage.presignGet = async (key) => `https://files.test/${key}?signed`;
});
afterAll(() => api?.close());

function jpeg(width = 600, height = 800): string {
  const sof = [0xff, 0xc0, 0x00, 0x0b, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff, 0x01, 0x01, 0x11, 0x00];
  return Buffer.from([0xff, 0xd8, ...sof, 0xff, 0xda, 0x00, 0x08, 0x01, 0x01, 0x00, 0x00, 0x3f, 0x00, 0x00, 0xff, 0xd9]).toString('base64');
}
const keysOf = (userId: string) => [...files.keys()].filter((key) => key.startsWith(`progress/${userId}/`));

it('needs consent, keeps one free photo a day, and keeps angles for Plus', async () => {
  const me = await api.account();
  const view = (await api.call<ProgressPhotosView>(me, 'GET', `/training/progress?today=${TODAY}`)).body;
  expect(view).toMatchObject({ consented: false, plus: false, angles: [], unassigned: 0, photos: [] });
  expect((await api.call<{ code: string }>(me, 'PUT', `/training/progress/photos?today=${TODAY}`, { day: TODAY, photo: jpeg() })).body.code).toBe('CONSENT_REQUIRED');

  expect((await api.call(me, 'POST', '/training/progress/consent')).status).toBe(204);
  const first = await api.call<ProgressPhoto>(me, 'PUT', `/training/progress/photos?today=${TODAY}`, { day: '2026-11-20', photo: jpeg(), thumb: jpeg(150, 200) });
  expect(first.status).toBe(200);
  expect(first.body).toMatchObject({ day: '2026-11-20', width: 600, height: 800, photoUrl: expect.stringContaining(`progress/${me.id}/`) });
  // A second photo the same day replaces the first, files included.
  await api.call(me, 'PUT', `/training/progress/photos?today=${TODAY}`, { day: '2026-11-20', photo: jpeg(), thumb: jpeg(150, 200) });
  await api.call(me, 'PUT', `/training/progress/photos?today=${TODAY}`, { day: TODAY, photo: jpeg() });
  expect(keysOf(me.id)).toHaveLength(3);
  // Free: no angles, no tomorrow.
  expect((await api.call<{ code: string }>(me, 'PUT', `/training/progress/photos?today=${TODAY}`, { day: TODAY, angle: 'front', photo: jpeg() })).body.code).toBe('PLUS_REQUIRED');
  expect((await api.call<{ code: string }>(me, 'PUT', '/training/progress/angles', { angles: ['front'] })).body.code).toBe('PLUS_REQUIRED');
  expect((await api.call(me, 'PUT', `/training/progress/photos?today=${TODAY}`, { day: '2026-12-03', photo: jpeg() })).status).toBe(400);

  let listed = (await api.call<ProgressPhotosView>(me, 'GET', `/training/progress?today=${TODAY}`)).body;
  expect(listed.photos.map((photo) => photo.day)).toEqual([TODAY, '2026-11-20']);
  expect(listed.photos[0]).not.toHaveProperty('photoUrl');
  expect(listed.unassigned).toBe(2);

  // Plus: angles, one photo per angle a day, and the earlier photos given an angle.
  await api.app.get(AiCoreService).setPaidPlus(me.id, 'paddle', true);
  expect((await api.call<{ angles: string[] }>(me, 'PUT', `/training/progress/angles?today=${TODAY}`, { angles: ['front', 'side', 'front'] })).body.angles).toEqual(['front', 'side']);
  await api.call(me, 'PUT', `/training/progress/photos?today=${TODAY}`, { day: TODAY, angle: 'side', photo: jpeg() });
  expect((await api.call<{ assigned: number }>(me, 'POST', `/training/progress/assign?today=${TODAY}`, { angle: 'front' })).body.assigned).toBe(2);
  listed = (await api.call<ProgressPhotosView>(me, 'GET', `/training/progress?today=${TODAY}`)).body;
  expect(listed).toMatchObject({ plus: true, angles: ['front', 'side'], unassigned: 0 });
  expect(listed.photos.map((photo) => photo.angle).sort()).toEqual(['front', 'front', 'side']);
  const fronts = (await api.call<ProgressPhotosView>(me, 'GET', `/training/progress?today=${TODAY}&angle=front`)).body.photos;
  expect(fronts.map((photo) => photo.day)).toEqual([TODAY, '2026-11-20']);

  // Moving a photo into a taken slot replaces what was there.
  const side = listed.photos.find((photo) => photo.angle === 'side')!;
  await api.call(me, 'PATCH', `/training/progress/photos/${side.id}?today=${TODAY}`, { angle: 'front' });
  expect((await api.call<ProgressPhotosView>(me, 'GET', `/training/progress?today=${TODAY}&angle=front`)).body.photos).toHaveLength(2);

  // Nobody else can read or delete one; deleting removes its files.
  const other = await api.account();
  expect((await api.call(other, 'GET', `/training/progress/photos/${side.id}`)).status).toBe(404);
  expect((await api.call(other, 'DELETE', `/training/progress/photos/${side.id}`)).status).toBe(404);
  const before = keysOf(me.id).length;
  expect((await api.call(me, 'DELETE', `/training/progress/photos/${side.id}`)).status).toBe(204);
  expect(keysOf(me.id)).toHaveLength(before - 1);
});

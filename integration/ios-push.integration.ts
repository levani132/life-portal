/**
 * LP-186: the iPhone app's notifications. With an Apple key configured the app registers its APNs
 * token (and whether it is a build from Xcode), stored as a device like the others; a notification
 * goes to it, a rest-over reminder does not (the phone rings its own), and sign-out forgets it.
 */
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import type { FoodPost, NotificationsConfig, PushDeviceSummary, PushPayload } from '@life-portal/shared-types';
import { startApi, type TestApi } from './harness';

let api: TestApi;
beforeAll(async () => {
  const { privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  api = await startApi({
    APNS_KEY_ID: 'ABCDE12345',
    APNS_TEAM_ID: 'SV43ML6496',
    APNS_PRIVATE_KEY: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  });
});
afterAll(() => api?.close());

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const TOKEN = 'ab12'.repeat(16);

it('registers the iPhone’s token, sends to it, keeps the development flag, and forgets it at sign-out', async () => {
  const ana = await api.account('ios-ana');
  const beka = await api.account('ios-beka');
  const config = (await api.call<NotificationsConfig>(ana, 'GET', '/notifications/config')).body;
  expect(config).toMatchObject({ available: true, ios: true });

  expect((await api.call(ana, 'POST', '/notifications/devices/native', { platform: 'apns', token: 'not hex!', label: 'iPhone app' })).status).toBe(400);
  const made = await api.call<{ id: string }>(ana, 'POST', '/notifications/devices/native', { platform: 'apns', token: TOKEN.toUpperCase(), sandbox: true, label: 'iPhone app', enable: true });
  expect(made.status).toBe(201);
  expect(await api.db.collection('push_devices').findOne({ userId: ana.id })).toMatchObject({ endpoint: `apns:${TOKEN}`, platform: 'apns', sandbox: true });
  // A later registration without the flag (a TestFlight build on the same phone) clears it.
  await api.call(ana, 'POST', '/notifications/devices/native', { platform: 'apns', token: TOKEN, label: 'iPhone app' });
  expect((await api.db.collection('push_devices').findOne({ userId: ana.id }))?.['sandbox']).toBeUndefined();
  const listed = (await api.call<PushDeviceSummary[]>(ana, 'GET', '/notifications/devices')).body;
  expect(JSON.stringify(listed)).not.toContain(TOKEN);

  const { PushSender } = await import('../apps/api/src/notifications/push-sender');
  const sender = api.app.get(PushSender);
  const sent: { endpoint: string; platform?: string; payload: PushPayload }[] = [];
  sender.send = (async (target: { endpoint: string; platform?: string }, payload: PushPayload) => {
    sent.push({ endpoint: target.endpoint, platform: target.platform, payload });
    return 'ok';
  }) as never;
  const post = (await api.call<FoodPost>(ana, 'POST', '/posts', { requestId: randomUUID(), title: 'Lunch', caption: '', audience: 'public' })).body;
  await api.call(beka, 'POST', `/posts/${post.id}/comments`, { text: 'Nice', requestId: randomUUID() });
  await wait(400);
  expect(sent).toEqual([expect.objectContaining({ endpoint: `apns:${TOKEN}`, platform: 'apns' })]);

  await api.call(ana, 'POST', '/notifications/devices/unregister', { endpoint: `apns:${TOKEN}` });
  expect(await api.db.collection('push_devices').countDocuments({ userId: ana.id })).toBe(0);
});

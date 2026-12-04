/**
 * LP-134: the Android app's notifications. With Firebase configured the app can register its
 * token, which is stored as a device like a browser's; a notification goes to it with its
 * channel, a rest-over reminder does not (the phone rings its own), and sign-out forgets it.
 */
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import type { FoodPost, NotificationsConfig, PushDeviceSummary, PushPayload } from '@life-portal/shared-types';
import { startApi, type TestApi } from './harness';

let api: TestApi;
beforeAll(async () => {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  api = await startApi({
    FCM_SERVICE_ACCOUNT_JSON: JSON.stringify({
      project_id: 'lp-test',
      client_email: 'push@lp-test.iam.gserviceaccount.com',
      private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
    }),
  });
});
afterAll(() => api?.close());

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const TOKEN = 'dGVzdA:APA91b' + 'x'.repeat(140);

describe('Android notifications', () => {
  it('registers the app’s token, sends to it in its channel, and forgets it at sign-out', async () => {
    const ana = await api.account('push-ana');
    const beka = await api.account('push-beka');
    const config = (await api.call<NotificationsConfig>(ana, 'GET', '/notifications/config')).body;
    expect(config).toMatchObject({ available: true, native: true });

    expect((await api.call(ana, 'POST', '/notifications/devices/native', { platform: 'fcm', token: 'bad token!', label: 'Android app' })).status).toBe(400);
    const made = await api.call<{ id: string }>(ana, 'POST', '/notifications/devices/native', { platform: 'fcm', token: TOKEN, label: 'Android app', enable: true });
    expect(made.status).toBe(201);
    const row = await api.db.collection('push_devices').findOne({ userId: ana.id });
    expect(row).toMatchObject({ endpoint: `fcm:${TOKEN}`, platform: 'fcm' });
    expect(row?.['keys']).toBeUndefined();
    // The token is never handed back.
    const listed = (await api.call<PushDeviceSummary[]>(ana, 'GET', '/notifications/devices')).body;
    expect(listed).toHaveLength(1);
    expect(JSON.stringify(listed)).not.toContain(TOKEN);

    const { PushSender } = await import('../apps/api/src/notifications/push-sender');
    const sender = api.app.get(PushSender);
    const sent: { endpoint: string; payload: PushPayload; channel?: string }[] = [];
    sender.send = (async (target: { endpoint: string }, payload: PushPayload, channel?: string) => {
      sent.push({ endpoint: target.endpoint, payload, channel });
      return 'ok';
    }) as never;

    const post = (await api.call<FoodPost>(ana, 'POST', '/posts', { requestId: randomUUID(), title: 'Lunch', caption: '', audience: 'public' })).body;
    await api.call(beka, 'POST', `/posts/${post.id}/comments`, { text: 'Nice', requestId: randomUUID() });
    await wait(400);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ endpoint: `fcm:${TOKEN}`, channel: 'social' });

    // Signing out removes it.
    await api.call(ana, 'POST', '/notifications/devices/unregister', { endpoint: `fcm:${TOKEN}` });
    expect(await api.db.collection('push_devices').countDocuments({ userId: ana.id })).toBe(0);
  });

  it('lets a message notification be answered from the phone, and nothing else in Messages', async () => {
    const ana = await api.account('reply-ana');
    const beka = await api.account('reply-beka');
    await api.call(ana, 'GET', '/social/me');
    await api.call(beka, 'GET', '/social/me');
    await api.call(ana, 'PUT', `/social/connections/${beka.id}`, { action: 'request' });
    await api.call(beka, 'PUT', `/social/connections/${ana.id}`, { action: 'accept' });
    const conversation = (await api.call<{ id: string }>(beka, 'POST', '/messages/conversations', { userId: ana.id })).body.id;
    await api.call(ana, 'POST', '/notifications/devices/native', { platform: 'fcm', token: `${TOKEN}r`, label: 'Android app', enable: true });

    const { PushSender } = await import('../apps/api/src/notifications/push-sender');
    const sender = api.app.get(PushSender);
    const sent: { channel?: string; replyTo?: string }[] = [];
    sender.send = (async (_target: unknown, _payload: PushPayload, channel?: string, replyTo?: string) => {
      sent.push({ channel, replyTo });
      return 'ok';
    }) as never;
    await api.call(beka, 'POST', `/messages/conversations/${conversation}/messages`, { requestId: randomUUID(), text: 'Lunch?' });
    await wait(400);
    expect(sent.at(-1)).toEqual({ channel: 'messages', replyTo: conversation });

    // The phone answers with its background key: sending to the chat works, reading it does not.
    const { key } = (await api.call<{ key: string }>(ana, 'POST', '/sync/device-key')).body;
    const exchanged = await fetch(`${api.url}/sync/token`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-sync-key': key }, body: '{}' });
    const phone = { accessToken: ((await exchanged.json()) as { accessToken: string }).accessToken };
    expect((await api.call(phone, 'POST', `/messages/conversations/${conversation}/messages`, { requestId: randomUUID(), text: 'Yes!' })).status).toBe(201);
    expect((await api.call(phone, 'GET', `/messages/conversations/${conversation}/messages`)).status).toBe(403);
    expect((await api.call(phone, 'POST', '/messages/conversations', { userId: beka.id })).status).toBe(403);
    expect((await api.call(phone, 'POST', `/messages/conversations/${conversation}/sync`, {})).status).toBe(403);
  });

  it('takes a notification back from the phone when what it was about is undone', async () => {
    const ana = await api.account('undo-ana');
    const beka = await api.account('undo-beka');
    await api.call(ana, 'GET', '/social/me');
    await api.call(beka, 'GET', '/social/me');
    await api.call(ana, 'POST', '/notifications/devices/native', { platform: 'fcm', token: `${TOKEN}u`, label: 'Android app', enable: true });
    const { PushSender } = await import('../apps/api/src/notifications/push-sender');
    const sender = api.app.get(PushSender);
    sender.send = (async () => 'ok') as never;
    const taken: string[] = [];
    sender.retract = (async (_target: unknown, tag: string) => {
      taken.push(tag);
      return 'ok';
    }) as never;

    const post = (await api.call<FoodPost>(ana, 'POST', '/posts', { requestId: randomUUID(), title: 'Soup', caption: '', audience: 'public' })).body;
    await api.call(beka, 'PUT', `/posts/${post.id}/like`);
    await wait(400);
    await api.call(beka, 'DELETE', `/posts/${post.id}/like`);
    await wait(400);
    expect(taken).toEqual([`postLike:${post.id}`]);

    // Only once: liking and unliking again within the window sent nothing new to take back.
    await api.call(beka, 'PUT', `/posts/${post.id}/like`);
    await api.call(beka, 'DELETE', `/posts/${post.id}/like`);
    await wait(400);
    expect(taken).toHaveLength(1);

    // A comment removed by its writer.
    const comment = (await api.call<{ id: string }>(beka, 'POST', `/posts/${post.id}/comments`, { text: 'Recipe?', requestId: randomUUID() })).body;
    await wait(400);
    await api.call(beka, 'DELETE', `/posts/${post.id}/comments/${comment.id}`);
    await wait(400);
    expect(taken).toEqual([`postLike:${post.id}`, `postComment:${post.id}`]);
  });
});

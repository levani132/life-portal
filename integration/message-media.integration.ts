/**
 * LP-84: photos and short videos in chats between people, through the same upload checks as
 * posts. Only the two members see them (signed per read); unsending, or either account being
 * deleted, removes the files. Storage is stubbed in memory.
 */
import { randomUUID } from 'node:crypto';
import type { ChatMessage, InboxEntry, MessagesPage } from '@life-portal/shared-types';
import { StorageService } from '../apps/api/src/storage/storage.module';
import { startApi, type TestApi } from './harness';

let api: TestApi;
const files = new Map<string, { bytes: number; contentType: string }>();

beforeAll(async () => {
  api = await startApi();
  const storage = api.app.get(StorageService);
  Object.defineProperty(storage, 'configured', { get: () => true, configurable: true });
  // An upload "arrives" the moment its link is made, with the declared size and type.
  storage.presignPut = async (key: string, contentType: string, bytes: number) => {
    files.set(key, { bytes, contentType });
    return { url: `https://files.test/${key}?put`, headers: { 'content-type': contentType } };
  };
  storage.head = async (key: string) => files.get(key) ?? null;
  storage.presignGet = async (key: string) => `https://files.test/${key}?signed`;
  storage.delete = async (key: string) => files.delete(key) || true;
});
afterAll(() => api?.close());

async function friends(names: [string, string]) {
  const [a, b] = await Promise.all(names.map((name) => api.account(name)));
  // Opening the social profile is what makes one; friends need both.
  await api.call(a, 'GET', '/social/me');
  await api.call(b, 'GET', '/social/me');
  await api.call(a, 'PUT', `/social/connections/${b.id}`, { action: 'request' });
  await api.call(b, 'PUT', `/social/connections/${a.id}`, { action: 'accept' });
  const opened = await api.call<{ id: string }>(a, 'POST', '/messages/conversations', { userId: b.id });
  const conversation = opened.body.id;
  return { a, b, conversation };
}

const upload = async (who: { accessToken: string }, kind: 'image' | 'video' = 'image') =>
  (
    await api.call<{ id: string }>(who, 'POST', '/media', kind === 'image'
      ? { kind, contentType: 'image/jpeg', bytes: 120_000, width: 1600, height: 1200 }
      : { kind, contentType: 'video/mp4', bytes: 4_000_000, width: 720, height: 1280, durationMs: 12_000, poster: { bytes: 60_000 } })
  ).body.id;

describe('photos in chats', () => {
  it('sends photos and a video with a caption, shows them to the other member only, and unsending removes the files', async () => {
    const { a: ana, b: beka, conversation } = await friends(['ana', 'beka']);
    const photo = await upload(ana);
    const clip = await upload(ana, 'video');
    expect(photo).toMatch(/^[0-9a-f]{24}$/);
    const sent = await api.call<ChatMessage>(ana, 'POST', `/messages/conversations/${conversation}/messages`, { requestId: randomUUID(), mediaIds: [photo, clip], text: 'Our dinner' });
    expect(sent.status).toBe(201);
    expect(sent.body).toMatchObject({ kind: 'media', text: 'Our dinner', media: [{ id: photo, kind: 'image', url: expect.stringContaining('?signed') }, { id: clip, kind: 'video', durationMs: 12_000, posterUrl: expect.stringContaining('?signed') }] });

    const seen = (await api.call<MessagesPage>(beka, 'GET', `/messages/conversations/${conversation}/messages`)).body.messages;
    expect(seen.at(-1)).toMatchObject({ kind: 'media', mine: false, media: [{ kind: 'image' }, { kind: 'video' }] });
    expect((await api.call<InboxEntry[]>(beka, 'GET', '/messages/conversations')).body[0].preview).toBe('Photo: Our dinner');

    // An upload already used cannot be sent again, nor someone else's.
    expect((await api.call(ana, 'POST', `/messages/conversations/${conversation}/messages`, { requestId: randomUUID(), mediaIds: [photo] })).status).toBe(400);
    expect((await api.call(beka, 'POST', `/messages/conversations/${conversation}/messages`, { requestId: randomUUID(), mediaIds: [await upload(ana)] })).status).toBe(400);
    // Photos and a post never go together.
    expect((await api.call(ana, 'POST', `/messages/conversations/${conversation}/messages`, { requestId: randomUUID(), mediaIds: [await upload(ana)], postId: '6b0000000000000000000001' })).status).toBe(400);

    const before = files.size;
    expect((await api.call(ana, 'DELETE', `/messages/conversations/${conversation}/messages/${sent.body.id}`)).status).toBe(200);
    expect(files.size).toBe(before - 3); // the photo, the clip and its poster
    expect((await api.call<MessagesPage>(beka, 'GET', `/messages/conversations/${conversation}/messages`)).body.messages.at(-1)).toMatchObject({ kind: 'unsent' });
  });

  it('a deleted account takes the photos of its conversations with it, whoever sent them', async () => {
    const { a: cy, b: dan, conversation } = await friends(['cy', 'dan']);
    const fromDan = await upload(dan);
    await api.call(dan, 'POST', `/messages/conversations/${conversation}/messages`, { requestId: randomUUID(), mediaIds: [fromDan] });
    const keysOfDan = [...files.keys()].filter((key) => key.includes(dan.id));
    expect(keysOfDan.length).toBeGreaterThan(0);
    await api.db.collection('users').updateOne({ email: cy.email }, { $unset: { passwordHash: 1 } });
    expect((await api.call(cy, 'POST', '/account/delete', { confirmEmail: cy.email })).status).toBe(200);
    expect(keysOfDan.filter((key) => files.has(key))).toEqual([]);
    expect(await api.db.collection('post_media').countDocuments({ _id: { $exists: true }, postId: { $regex: '^msg:' }, userId: dan.id })).toBe(0);
  });
});

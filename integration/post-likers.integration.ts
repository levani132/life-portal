/**
 * LP-40: who liked a post. Everyone who can read the post sees the full count; the author sees
 * every liker; anyone else sees themselves, friends, pages and people who can be found, and the
 * rest only as a number. Blocked people are never named.
 */
import { randomUUID } from 'node:crypto';
import type { FoodPost, PostLikers } from '@life-portal/shared-types';
import { startApi, type Account, type TestApi } from './harness';

let api: TestApi;
beforeAll(async () => {
  api = await startApi();
});
afterAll(() => api?.close());

const profile = async (who: Account, name: string, discoverable: boolean) =>
  expect((await api.call(who, 'PUT', '/social/me', { username: `${name.toLowerCase()}${Date.now().toString(36)}`, displayName: name, bio: '', discoverable })).status).toBeLessThan(300);
const likers = async (who: Account, postId: string) => (await api.call<PostLikers>(who, 'GET', `/posts/${postId}/likes`)).body;
const names = (page: PostLikers) => page.people.map((person) => person.displayName).sort();

it('shows the author every liker, and others only who they may see', async () => {
  const [ana, beka, cara, dato, eka] = await Promise.all(['ana', 'beka', 'cara', 'dato', 'eka'].map((name) => api.account(`likers-${name}`)));
  await profile(ana, 'Ana', true);
  await profile(beka, 'Beka', true); // can be found
  await profile(cara, 'Cara', false); // private
  await profile(dato, 'Dato', false); // private, Eka's friend
  await profile(eka, 'Eka', false);
  await api.call(dato, 'PUT', `/social/connections/${eka.id}`, { action: 'request' });
  await api.call(eka, 'PUT', `/social/connections/${dato.id}`, { action: 'accept' });

  const post = (await api.call<FoodPost>(ana, 'POST', '/posts', { requestId: randomUUID(), title: '', caption: 'Like me', audience: 'public' })).body;
  for (const who of [beka, cara, dato]) await api.call(who, 'PUT', `/posts/${post.id}/like`, {});

  // The author: everyone.
  const own = await likers(ana, post.id);
  expect(own.total).toBe(3);
  expect(names(own)).toEqual(['Beka', 'Cara', 'Dato']);
  expect(own.hidden).toBe(0);

  // Eka: Beka can be found, Dato is a friend; Cara is private, so only counted.
  const seen = await likers(eka, post.id);
  expect(seen.total).toBe(3);
  expect(names(seen)).toEqual(['Beka', 'Dato']);
  expect(seen.people.find((person) => person.displayName === 'Dato')?.friend).toBe(true);
  expect(seen.hidden).toBe(1);

  // Cara sees herself.
  expect(names(await likers(cara, post.id))).toEqual(['Beka', 'Cara']);

  // A block hides the liker even from the author, but the count stays.
  await api.call(ana, 'PUT', `/social/connections/${beka.id}`, { action: 'block' });
  const after = await likers(ana, post.id);
  expect(after.total).toBe(3);
  expect(names(after)).toEqual(['Cara', 'Dato']);
  expect(after.hidden).toBe(1);

  // Someone who cannot read the post cannot read its likers.
  const hidden = (await api.call<FoodPost>(ana, 'POST', '/posts', { requestId: randomUUID(), title: '', caption: 'Mine', audience: 'private' })).body;
  expect((await api.call(eka, 'GET', `/posts/${hidden.id}/likes`)).status).toBeGreaterThanOrEqual(400);
});

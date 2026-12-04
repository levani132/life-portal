/**
 * LP-38: searching posts through the real API and Mongo. Only what For You may show is found:
 * public, original posts by people who can be found, read with the same checks; words match the
 * title, caption and published food and training names; filters read the post as the viewer gets it.
 */
import { randomUUID } from 'node:crypto';
import type { PostPage } from '@life-portal/shared-types';
import { startApi, type Account, type TestApi } from './harness';

let api: TestApi;
beforeAll(async () => {
  api = await startApi();
});
afterAll(() => api?.close());

const findable = (who: Account, name: string) => api.call(who, 'PUT', '/social/me', { username: `${name}-${randomUUID().slice(0, 6)}`, displayName: name, bio: '', discoverable: true });
const titles = (page: PostPage) => page.posts.map((post) => post.title || post.caption);

it('finds public posts by words and filters, and nothing it may not show', async () => {
  const ana = await api.account('search-ana');
  const beka = await api.account('search-beka');
  const hidden = await api.account('search-hidden');
  await findable(beka, 'beka');
  await api.call(hidden, 'GET', '/social/me');

  const food = (await api.call<{ id: string }>(beka, 'POST', '/nutrition/foods', { name: 'Chicken rice bowl', servingSize: 400, entryMode: 'per_serving', energyKcal: 560, proteinMg: 45_000, carbMg: 60_000, fatMg: 12_000 })).body;
  const source = { kind: 'food', foodId: food.id };
  const { previewHash } = (await api.call<{ previewHash: string }>(beka, 'POST', '/posts/preview', { source })).body;
  await api.call(beka, 'POST', '/posts', { requestId: randomUUID(), title: 'Lunch prep', caption: '', audience: 'public', source, previewHash });
  await api.call(beka, 'POST', '/posts', { requestId: randomUUID(), title: '', caption: 'Chicken soup for the soul', audience: 'friends' });
  await api.call(beka, 'POST', '/posts', { requestId: randomUUID(), title: '', caption: 'Morning run by the river', audience: 'public' });
  // Someone who cannot be found: their public post is not found either.
  await api.call(hidden, 'POST', '/posts', { requestId: randomUUID(), title: '', caption: 'Chicken wings', audience: 'public' });

  const search = async (query: string) => (await api.call<PostPage>(ana, 'GET', `/posts/search?${query}`)).body;
  // A food's own name matches, not only the title; friends-only and unfindable posts never do.
  expect(titles(await search('q=chicken'))).toEqual(['Lunch prep']);
  expect(titles(await search('q=RIVER'))).toEqual(['Morning run by the river']);
  expect(titles(await search('q=%28chicken'))).toEqual([]);

  // Filters, on the post as served: 560 kcal and 45 g protein per serving.
  expect(titles(await search('type=meal&minProteinG=40&maxKcal=600'))).toEqual(['Lunch prep']);
  expect(titles(await search('maxKcal=500'))).toEqual([]);
  expect(titles(await search('type=training'))).toEqual([]);
  expect((await api.call(ana, 'GET', '/posts/search?type=dessert')).status).toBe(400);
});

import { markStale, onScreen, registerRefreshKey, resetRefreshScopes, setActiveRefreshScope } from './refresh-scope';

afterEach(resetRefreshScopes);

it('refreshes what the open tab and the shell read, not what only hidden tabs read', () => {
  setActiveRefreshScope('/');
  registerRefreshKey('/', '/dashboard');
  registerRefreshKey('/profile', '/posts/mine');
  registerRefreshKey('/profile', '/dashboard');
  expect(onScreen('/dashboard')).toBe(true);
  expect(onScreen('/posts/mine')).toBe(false);
  // Nobody registered it: the shell's or a page's own read.
  expect(onScreen('/notifications')).toBe(true);
});

it('stops counting a reader once it unmounts, and hands skipped keys to the tab when it opens', () => {
  setActiveRefreshScope('/');
  const stop = registerRefreshKey('/', '/training/summary');
  registerRefreshKey('/profile', '/training/summary');
  expect(onScreen('/training/summary')).toBe(true);
  stop();
  expect(onScreen('/training/summary')).toBe(false);
  markStale('/training/summary');
  expect(setActiveRefreshScope('/profile')).toEqual(['/training/summary']);
  expect(setActiveRefreshScope('/')).toEqual([]);
});

import { isRefreshScopeActive, markStale, onScreen, registerRefreshKey, resetRefreshScopes, setActiveRefreshScope } from './refresh-scope';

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
});

it('reads a tab again when it opens after being out of sight a while, and pauses it meanwhile', () => {
  setActiveRefreshScope('/', 0);
  registerRefreshKey('/messages', '/messages/conversations');
  // Opened the first time: its reads waited while it was hidden.
  expect(setActiveRefreshScope('/messages', 1_000)).toEqual(['/messages/conversations']);
  setActiveRefreshScope('/', 2_000);
  expect(isRefreshScopeActive('/messages')).toBe(false);
  expect(isRefreshScopeActive(null)).toBe(true);
  // Back after five seconds: nothing missed.
  expect(setActiveRefreshScope('/messages', 7_000)).toEqual([]);
  setActiveRefreshScope('/', 8_000);
  // Back after a minute: read again.
  expect(setActiveRefreshScope('/messages', 68_000)).toEqual(['/messages/conversations']);
});

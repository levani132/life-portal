import { routePattern } from './request-timing';

it('names a route by its pattern, never its ids', () => {
  expect(routePattern({ baseUrl: '', route: { path: '/api/social/profiles/:id' }, path: '/api/social/profiles/abc', originalUrl: '/api/social/profiles/6b11494c825ba08a62505237?x=1' })).toBe('/api/social/profiles/:id');
  expect(routePattern({ baseUrl: '', route: undefined, path: '', originalUrl: '/api/posts/6b11494c825ba08a62505237/engagement?today=2026-12-03' })).toBe('/api/posts/:id/engagement');
});

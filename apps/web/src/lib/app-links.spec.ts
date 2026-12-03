import { appleAppSiteAssociation, assetLinks, inAppPath } from './app-links';

it('opens our own links in the app, and nothing else', () => {
  const site = 'https://lifeportal.one';
  expect(inAppPath('https://lifeportal.one/posts/abc?k=1#c', site)).toBe('/posts/abc?k=1#c');
  expect(inAppPath('https://www.lifeportal.one/@ana', site)).toBe('/@ana');
  expect(inAppPath('http://lifeportal.one/posts/abc', site)).toBeNull();
  expect(inAppPath('https://lifeportal.one.evil.com/posts/abc', site)).toBeNull();
  expect(inAppPath('one.lifeportal.app://auth/google#code=x', site)).toBeNull();
  expect(inAppPath('not a url', site)).toBeNull();
});

it('serves valid files that claim nothing until the app ids are known', () => {
  expect(assetLinks()).toEqual([]);
  expect(appleAppSiteAssociation()).toEqual({ applinks: { details: [] }, webcredentials: { apps: [] } });
});

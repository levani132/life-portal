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

it('names the app and its signing certificates for Android, and the team’s app for iOS', () => {
  const [link] = assetLinks();
  expect(link?.target.package_name).toBe('one.lifeportal.app');
  for (const print of link?.target.sha256_cert_fingerprints ?? []) expect(print).toMatch(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
  const apple = appleAppSiteAssociation();
  expect(apple.webcredentials.apps).toEqual(['SV43ML6496.one.lifeportal.app']);
  expect(apple.applinks.details[0].appIDs).toEqual(['SV43ML6496.one.lifeportal.app']);
  expect(apple.applinks.details[0].components).toContainEqual({ '/': '/posts/*' });
});

import { resolveBundlePath } from './native-routes';

/** A few files of a real native bundle (apps/web/.next-native). */
const files = new Set([
  '/index.html', '/index.txt', '/login.html', '/login.txt', '/settings.html', '/settings/pages.html',
  '/posts/_.html', '/posts/_.txt', '/posts/_/__next.posts.$d$id.txt', '/u/_.html', '/u/_.txt',
  '/settings/pages/_.html', '/settings/pages/_.txt', '/_next/static/chunks/a.js', '/icon.svg',
]);
const resolve = (path: string) => resolveBundlePath(path, (file) => files.has(file));

describe('resolveBundlePath (LP-130)', () => {
  it('serves a page by its address, and files as they are', () => {
    expect(resolve('/')).toBe('/index.html');
    expect(resolve('/login')).toBe('/login.html');
    expect(resolve('/login/')).toBe('/login.html');
    expect(resolve('/login.txt')).toBe('/login.txt');
    expect(resolve('/settings/pages')).toBe('/settings/pages.html');
    expect(resolve('/_next/static/chunks/a.js')).toBe('/_next/static/chunks/a.js');
    expect(resolve('/icon.svg?v=2')).toBe('/icon.svg');
  });
  it('serves the template for any id, with Next’s data files', () => {
    expect(resolve('/posts/66a1b2')).toBe('/posts/_.html');
    expect(resolve('/posts/66a1b2.txt')).toBe('/posts/_.txt');
    expect(resolve('/posts/66a1b2/__next.posts.$d$id.txt')).toBe('/posts/_/__next.posts.$d$id.txt');
    expect(resolve('/settings/pages/66a1b2')).toBe('/settings/pages/_.html');
  });
  it('treats /@name as /u/name', () => {
    expect(resolve('/@ana')).toBe('/u/_.html');
    expect(resolve('/@ana.txt')).toBe('/u/_.txt');
    expect(resolve('/@ana.b')).toBe('/u/_.html');
  });
  it('falls back to the home page', () => {
    expect(resolve('/nowhere/at/all')).toBe('/index.html');
  });
});

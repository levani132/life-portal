import { isSignedMedia, mediaKey, overflow } from './media-cache';

const signed = 'https://acct.r2.cloudflarestorage.com/bucket/posts/a.jpg?X-Amz-Signature=abc&X-Amz-Expires=600';

it('knows our signed photos, and a photo by its address without the signature', () => {
  expect(isSignedMedia(signed)).toBe(true);
  expect(isSignedMedia('https://example.com/a.jpg?X-Amz-Signature=x')).toBe(false);
  expect(isSignedMedia('https://acct.r2.cloudflarestorage.com/bucket/a.jpg')).toBe(false);
  expect(isSignedMedia('/icons/x.png')).toBe(false);
  expect(mediaKey(signed)).toBe('https://acct.r2.cloudflarestorage.com/bucket/posts/a.jpg');
  expect(mediaKey(signed.replace('abc', 'def'))).toBe(mediaKey(signed));
});

it('lets the least recently shown photos go beyond the limit', () => {
  const index = { a: { file: 'a', at: 3 }, b: { file: 'b', at: 1 }, c: { file: 'c', at: 2 } };
  expect(overflow(index, 2)).toEqual(['b']);
  expect(overflow(index, 5)).toEqual([]);
});

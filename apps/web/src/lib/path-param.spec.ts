import { paramFromPath } from './path-param';

describe('paramFromPath (LP-130)', () => {
  it('reads the id from the address the template page was served for', () => {
    expect(paramFromPath('/posts/66a1b2', 1)).toBe('66a1b2');
    expect(paramFromPath('/settings/pages/66a1b2', 2)).toBe('66a1b2');
    expect(paramFromPath('/messages/abc/', 1)).toBe('abc');
  });
  it('treats /@name as /u/name', () => {
    expect(paramFromPath('/@ana', 1)).toBe('ana');
    expect(paramFromPath('/u/ana', 1)).toBe('ana');
  });
  it('decodes and tolerates a missing segment', () => {
    expect(paramFromPath('/u/ana%20b', 1)).toBe('ana b');
    expect(paramFromPath('/posts', 1)).toBe('');
  });
});

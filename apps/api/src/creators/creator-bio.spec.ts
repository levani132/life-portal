import { cleanTrybeClick } from '../billing/trybe-rules';
import { bioNameCandidates, bioNameProblem, defaultBioName, latestApprovedCode } from './creator-bio';
import type { TrybeSubmissionInfo } from './trybe-brand';

describe('bio names (LP-355)', () => {
  it('takes 3–30 lowercase letters, digits and _, and no reserved word', () => {
    expect(bioNameProblem('ana_eats')).toBeUndefined();
    expect(bioNameProblem('a1_')).toBeUndefined();
    for (const bad of ['ab', 'Ana', 'ana-eats', 'ana.eats', 'x'.repeat(31), '', 'ანა']) expect(bioNameProblem(bad)).toBe('format');
    for (const word of ['admin', 'join', 'api', 'creators', 'lifeportal']) expect(bioNameProblem(word)).toBe('reserved');
  });
  it('makes a default from a username, or nothing when too short', () => {
    expect(defaultBioName('Ana.Eats')).toBe('anaeats');
    expect(defaultBioName('levan_b')).toBe('levan_b');
    expect(defaultBioName('Zoë')).toBe('zoe');
    expect(defaultBioName('ab')).toBeUndefined();
    expect(defaultBioName(undefined)).toBeUndefined();
    expect(defaultBioName('x'.repeat(40))).toHaveLength(30);
  });
  it('tries the name, then numbered and random variants, all valid', () => {
    const names = bioNameCandidates('ana', () => '4821');
    expect(names[0]).toBe('ana');
    expect(names).toContain('ana2');
    expect(names[names.length - 1]).toBe('ana_4821');
    // A reserved base is skipped, its variants kept.
    expect(bioNameCandidates('admin', () => '1000')[0]).toBe('admin2');
    for (const name of bioNameCandidates('x'.repeat(30))) expect(bioNameProblem(name)).toBeUndefined();
  });
});

describe('latestApprovedCode (LP-355)', () => {
  const item = (code: string, creator: string, submittedAt?: string, status?: string): TrybeSubmissionInfo => ({ code, creator: { id: creator, name: 'x' }, ...(submittedAt ? { submittedAt } : {}), ...(status ? { status } : {}) });
  it('picks the creator’s newest approved video', () => {
    const items = [
      item('old00001', 'creator_a', '2026-12-01T00:00:00Z', 'approved'),
      item('new00002', 'creator_a', '2026-12-10T00:00:00Z', 'approved'),
      item('pend0003', 'creator_a', '2026-12-11T00:00:00Z', 'pending'),
      item('othr0004', 'creator_b', '2026-12-12T00:00:00Z', 'approved'),
    ];
    expect(latestApprovedCode(items, 'creator_a')).toBe('new00002');
    expect(latestApprovedCode(items, 'creator_c')).toBeUndefined();
    expect(latestApprovedCode([item('pend0003', 'creator_a', '2026-12-11T00:00:00Z', 'rejected')], 'creator_a')).toBeUndefined();
  });
});

describe('a click’s via (LP-355)', () => {
  const now = new Date('2026-12-12T10:00:00Z');
  it('keeps via=bio and drops anything else', () => {
    expect(cleanTrybeClick('1e7a7b09', '2026-12-12T09:00:00Z', now, 'bio')).toEqual({ code: '1e7a7b09', clickedAt: '2026-12-12T09:00:00.000Z', via: 'bio' });
    expect(cleanTrybeClick('1e7a7b09', '2026-12-12T09:00:00Z', now, 'ads')).toEqual({ code: '1e7a7b09', clickedAt: '2026-12-12T09:00:00.000Z' });
    expect(cleanTrybeClick(undefined, undefined, now, 'bio')).toBeUndefined();
  });
});

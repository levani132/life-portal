import { normaliseCreatorName, trybeCodeFromPaste, trybeCreatorHandles, trybeCreatorMatches } from './creator-link-rules';
import { trybeSubmission } from './trybe-brand';

describe('normaliseCreatorName', () => {
  it('drops case, @, spaces and punctuation, and keeps letters of any script', () => {
    expect(normaliseCreatorName('@Ana.Eats ')).toBe('anaeats');
    expect(normaliseCreatorName('ana_eats!')).toBe('anaeats');
    expect(normaliseCreatorName('ნინო ფიტი')).toBe('ნინოფიტი');
    expect(normaliseCreatorName(undefined)).toBe('');
  });
});

describe('trybeCreatorMatches', () => {
  const applicant = { trybeName: 'Ana K.', handles: { tiktok: 'ana.eats', instagram: 'anafit' } };
  it('matches Trybe’s name against the Trybe name or a handle, exactly after normalising', () => {
    expect(trybeCreatorMatches(applicant, { name: 'ana k' })).toBe(true);
    expect(trybeCreatorMatches(applicant, { name: 'Ana Eats' })).toBe(true);
    expect(trybeCreatorMatches(applicant, { name: 'Someone', handles: ['@AnaFit'] })).toBe(true);
  });
  it('is never fuzzy, and never compares too short a name or the applicant’s own name', () => {
    expect(trybeCreatorMatches(applicant, { name: 'Ana' })).toBe(false);
    expect(trybeCreatorMatches(applicant, { name: 'ana.eats2' })).toBe(false);
    expect(trybeCreatorMatches({ handles: { tiktok: 'ab' } }, { name: 'AB' })).toBe(false);
    expect(trybeCreatorMatches({ handles: { tiktok: 'someone' } }, { name: '' })).toBe(false);
  });
});

describe('trybeCodeFromPaste', () => {
  it('reads a bare code, a lifeportal.one link and any link carrying trybe=', () => {
    expect(trybeCodeFromPaste(' AbCd1234 ')).toEqual({ code: 'AbCd1234' });
    expect(trybeCodeFromPaste('https://lifeportal.one/join?trybe=AbCd1234')).toEqual({ code: 'AbCd1234' });
    expect(trybeCodeFromPaste('lifeportal.one/join?utm_source=x&trybe=AbCd1234&utm=y')).toEqual({ code: 'AbCd1234' });
    expect(trybeCodeFromPaste('Watch this https://lifeportal.one/join?TRYBE=AbCd1234#top')).toEqual({ code: 'AbCd1234' });
  });
  it('refuses a link without the code (a short link is never opened) and anything else', () => {
    expect(trybeCodeFromPaste('https://jointrybe.com/r/xyz')).toEqual({ unreadable: true });
    expect(trybeCodeFromPaste('https://lifeportal.one/join?trybe=<script>')).toEqual({ unreadable: true });
    expect(trybeCodeFromPaste('https://lifeportal.one/join?trybe=%E0%A4%A')).toEqual({ unreadable: true });
    expect(trybeCodeFromPaste('')).toEqual({ unreadable: true });
    expect(trybeCodeFromPaste(42)).toEqual({ unreadable: true });
  });
});

describe('trybeCreatorHandles', () => {
  it('reads handles only where they are, and nothing else', () => {
    expect(trybeCreatorHandles({ id: 'c', name: 'Ana', instagram_handle: '@anafit', socials: [{ handle: 'ana.eats' }, { platform: 'x' }] })).toEqual(['@anafit', 'ana.eats']);
    expect(trybeCreatorHandles({ social_handles: { tiktok: 'ana', youtube: 3 } })).toEqual(['ana']);
    expect(trybeCreatorHandles(null)).toEqual([]);
  });
  it('carries them on a submission’s creator', () => {
    expect(trybeSubmission({ trybe_id: 'AbCd1234', creator: { id: 'creator_a', name: 'Ana', username: 'anafit' } })).toEqual({ code: 'AbCd1234', creator: { id: 'creator_a', name: 'Ana', handles: ['anafit'] } });
  });
});

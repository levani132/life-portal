import { autoMatch, matchReason, normaliseCreatorName, trybeCodeFromPaste } from './creator-link-rules';
import { trybeCreatorOption, trybeSubmission } from './trybe-brand';

describe('normaliseCreatorName', () => {
  it('drops case, @, spaces and punctuation, and keeps letters of any script', () => {
    expect(normaliseCreatorName('@Ana.Eats ')).toBe('anaeats');
    expect(normaliseCreatorName('ana_eats!')).toBe('anaeats');
    expect(normaliseCreatorName('ნინო ფიტი')).toBe('ნინოფიტი');
    expect(normaliseCreatorName(null)).toBe('');
  });
});

describe('matchReason (LP-349)', () => {
  const applicant = { name: 'Ana Kapanadze', trybeName: 'Ana K.', handles: { tiktok: 'ana.eats', instagram: 'anafit' } };
  it('matches Trybe’s name against the Trybe name or the name, then Trybe’s Instagram or TikTok against a handle', () => {
    expect(matchReason(applicant, { id: 'c', name: 'ana k' })).toBe('name');
    expect(matchReason(applicant, { id: 'c', name: 'ANA KAPANADZE' })).toBe('name');
    expect(matchReason(applicant, { id: 'c', name: 'Someone', instagram: '@AnaFit' })).toBe('instagram');
    expect(matchReason(applicant, { id: 'c', name: 'Someone', tiktok: 'ana_eats' })).toBe('tiktok');
  });
  it('is never fuzzy and never compares too short a name; a handle is not compared with Trybe’s name', () => {
    expect(matchReason(applicant, { id: 'c', name: 'Ana' })).toBeUndefined();
    expect(matchReason(applicant, { id: 'c', name: 'Ana Eats' })).toBeUndefined();
    expect(matchReason(applicant, { id: 'c', name: 'x', instagram: 'anafit2' })).toBeUndefined();
    expect(matchReason({ name: 'Al', handles: { tiktok: 'al' } }, { id: 'c', name: 'AL', tiktok: 'al' })).toBeUndefined();
  });
});

describe('autoMatch (LP-349)', () => {
  const applicant = { name: 'Ana Kapanadze', handles: { instagram: 'anafit' } };
  const ana = { id: 'creator_ana', name: 'Ana Kapanadze' };
  const other = { id: 'creator_other', name: 'Other', instagram: 'anafit' };
  const none = { taken: new Set<string>(), skip: new Set<string>() };
  it('links exactly one match, with its reason', () => {
    expect(autoMatch(applicant, [ana, { id: 'creator_x', name: 'Ben' }], none)).toEqual({ creator: ana, reason: 'name' });
    expect(autoMatch(applicant, [other], none)).toEqual({ creator: other, reason: 'instagram' });
  });
  it('does nothing on no match or several', () => {
    expect(autoMatch(applicant, [{ id: 'creator_x', name: 'Ben' }], none)).toBeUndefined();
    expect(autoMatch(applicant, [ana, other], none)).toBeUndefined();
    expect(autoMatch(applicant, [ana, { ...ana, id: 'creator_twin' }], none)).toBeUndefined();
  });
  it('never links a creator linked to another account, even when it is the only match', () => {
    expect(autoMatch(applicant, [ana], { taken: new Set(['creator_ana']), skip: new Set() })).toBeUndefined();
    // A taken one still makes the match ambiguous.
    expect(autoMatch(applicant, [ana, other], { taken: new Set(['creator_other']), skip: new Set() })).toBeUndefined();
  });
  it('skips the creators this application was unlinked from', () => {
    expect(autoMatch(applicant, [ana], { taken: new Set(), skip: new Set(['creator_ana']) })).toBeUndefined();
    expect(autoMatch(applicant, [ana, other], { taken: new Set(), skip: new Set(['creator_ana']) })).toEqual({ creator: other, reason: 'instagram' });
  });
});

describe('trybeCodeFromPaste', () => {
  it('reads a bare code, a lifeportal.one link and any link carrying trybe=', () => {
    expect(trybeCodeFromPaste(' 1a2b3c4d ')).toEqual({ code: '1a2b3c4d' });
    expect(trybeCodeFromPaste('https://lifeportal.one/join?trybe=1a2b3c4d')).toEqual({ code: '1a2b3c4d' });
    expect(trybeCodeFromPaste('lifeportal.one/join?utm_source=x&trybe=1a2b3c4d&utm=y')).toEqual({ code: '1a2b3c4d' });
  });
  it('recognises Trybe’s share page, which can never be resolved (LP-349)', () => {
    for (const text of ['https://jointrybe.com/s/cmxj7q18000040wi0jlu4d9rm', 'www.jointrybe.com/s/cmxj7q18000040wi0jlu4d9rm', 'My video: https://jointrybe.com/s/x'])
      expect(trybeCodeFromPaste(text)).toEqual({ trybePage: true });
    expect(trybeCodeFromPaste('https://evil.jointrybe.com/s/cmxj7q18000040wi0jlu4d9rm')).toEqual({ unreadable: true });
  });
  it('refuses anything else', () => {
    expect(trybeCodeFromPaste('https://jointrybe.com/r/xyz')).toEqual({ unreadable: true });
    expect(trybeCodeFromPaste('https://lifeportal.one/join?trybe=<script>')).toEqual({ unreadable: true });
    expect(trybeCodeFromPaste('https://lifeportal.one/join?trybe=%E0%A4%A')).toEqual({ unreadable: true });
    expect(trybeCodeFromPaste('')).toEqual({ unreadable: true });
    expect(trybeCodeFromPaste(42)).toEqual({ unreadable: true });
  });
});

describe('Trybe’s objects as the Brand API sends them (LP-349)', () => {
  it('reads a submission’s trybe_id and creator id and name', () => {
    const item = { id: 'submission_0f8fad5b-d9cb-469f-a165-70867728950e', trybe_id: '8950e123', status: 'approved', creator: { id: 'creator_7c9e6679-7425-40de-944b-e07fc1f90ae7', name: 'Ana', instagram: null, tiktok: 'ana' } };
    expect(trybeSubmission(item)).toEqual({ code: '8950e123', creator: { id: 'creator_7c9e6679-7425-40de-944b-e07fc1f90ae7', name: 'Ana' } });
  });
  it('reads a creator’s instagram and tiktok usernames when set', () => {
    expect(trybeCreatorOption({ id: 'creator_a', name: 'Ana', instagram: 'anafit', tiktok: null })).toEqual({ id: 'creator_a', name: 'Ana', instagram: 'anafit' });
  });
});

import { attribution, signupClick } from './auth.service';

const now = new Date('2026-12-11T12:00:00Z');
const vid = '3f1c2a9e-7b4d-4c1e-9a2b-5d6e7f8a9b0c';

describe('attribution at sign-up (LP-287, LP-331)', () => {
  it('keeps the visitor ID and the link click together', () => {
    const click = signupClick({ trybeCode: 'AbCd1234', trybeClickedAt: '2026-12-10T09:00:00.000Z' }, now);
    expect(attribution(vid, click, now)).toEqual({ attribution: { trybeVid: vid, at: now, trybeCode: 'AbCd1234', clickedAt: new Date('2026-12-10T09:00:00.000Z') } });
  });

  it('keeps either alone, and nothing when neither is right', () => {
    expect(attribution(vid, undefined, now)).toEqual({ attribution: { trybeVid: vid, at: now } });
    expect(attribution(undefined, { code: 'AbCd1234', clickedAt: now.toISOString() }, now)).toEqual({ attribution: { at: now, trybeCode: 'AbCd1234', clickedAt: now } });
    expect(attribution('bad', signupClick({ trybeCode: 'no good', trybeClickedAt: now.toISOString() }, now), now)).toEqual({});
  });
});

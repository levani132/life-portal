import { codeChallenge, flowClick, isBindingHash, safeReturnTo, sha256, signupFlowClick } from './google-rules';

describe('safeReturnTo (issue #28)', () => {
  it('keeps a path on the web app', () => {
    expect(safeReturnTo('/settings/security')).toBe('/settings/security');
    expect(safeReturnTo('/training?tab=plans')).toBe('/training?tab=plans');
  });

  it('turns anything that could leave the site into /', () => {
    for (const bad of ['https://evil.example', '//evil.example', '/\\evil.example', 'evil', '/a\nb', '/a\\b', '', 7, undefined, '/'.padEnd(201, 'a')]) {
      expect(safeReturnTo(bad)).toBe('/');
    }
  });
});

describe('PKCE and binding', () => {
  it('computes the RFC 7636 S256 challenge', () => {
    // The example from RFC 7636, appendix B.
    expect(codeChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk')).toBe('E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  });

  it('accepts only a SHA-256 hex digest as a binding hash', () => {
    expect(isBindingHash(sha256('x'))).toBe(true);
    expect(isBindingHash('x')).toBe(false);
    expect(isBindingHash(sha256('x').toUpperCase())).toBe(false);
  });
});

describe('the creator link carried through Google or Apple (LP-341)', () => {
  const now = new Date('2026-12-11T12:00:00.000Z');

  it('keeps a code that looks like one, with its time no later than now', () => {
    expect(flowClick('AbCd1234', '2026-12-11T11:00:00.000Z', now)).toEqual({ trybeCode: 'AbCd1234', trybeClickedAt: '2026-12-11T11:00:00.000Z' });
    expect(flowClick('AbCd1234', '2099-01-01T00:00:00.000Z', now)).toEqual({ trybeCode: 'AbCd1234', trybeClickedAt: now.toISOString() });
    expect(flowClick('<script>', '2026-12-11T11:00:00.000Z', now)).toEqual({});
    expect(flowClick(undefined, undefined, now)).toEqual({});
    expect(flowClick(['AbCd1234'], 'x', now)).toEqual({});
  });

  it('makes the new account with the later of the carried click and the one the page sends', () => {
    const carried = { trybeCode: 'Carried1', trybeClickedAt: '2026-12-11T10:00:00.000Z' };
    expect(signupFlowClick(carried, {}, now)).toEqual({ code: 'Carried1', clickedAt: '2026-12-11T10:00:00.000Z' });
    expect(signupFlowClick(carried, { trybeCode: 'Stored01', trybeClickedAt: '2026-12-01T10:00:00.000Z' }, now)?.code).toBe('Carried1');
    expect(signupFlowClick(carried, { trybeCode: 'Stored01', trybeClickedAt: '2026-12-11T11:00:00.000Z' }, now)?.code).toBe('Stored01');
    expect(signupFlowClick({}, {}, now)).toBeUndefined();
  });
});

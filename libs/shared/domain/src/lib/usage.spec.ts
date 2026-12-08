import { arrivalFrom, campaignKey, cleanTag, visitPage, visitSource, usageReport, type UsageEvent } from './usage';

const TODAY = '2026-11-22';
const ev = (userId: string, day: string, kind: UsageEvent['kind'] = 'food'): UsageEvent => ({ userId, day, kind });

describe('usageReport', () => {
  it('counts distinct people per day and per window, and what they did', () => {
    const report = usageReport({
      today: TODAY,
      range: 7,
      totalAccounts: 10,
      signups: [{ userId: 'a', day: '2026-11-20' }, { userId: 'b', day: '2026-11-22' }, { userId: 'old', day: '2026-10-01' }],
      events: [
        ev('a', TODAY), ev('a', TODAY, 'training'), ev('a', TODAY, 'post'), ev('a', TODAY),
        ev('c', TODAY, 'social'),
        ev('a', '2026-11-20'), ev('d', '2026-11-18', 'weight'),
        ev('e', '2026-11-01'), // outside 7 days, inside 30
        ev('f', '2026-11-23'), // the future is ignored
      ],
    });
    expect(report.days).toHaveLength(7);
    expect(report.days[0].day).toBe('2026-11-16');
    expect(report.days[6]).toEqual({ day: TODAY, newAccounts: 1, active: 2, food: 1, training: 1, posted: 1 });
    expect(report.days[4]).toMatchObject({ day: '2026-11-20', newAccounts: 1, active: 1 });
    expect(report).toMatchObject({ totalAccounts: 10, newAccounts: 2, activeToday: 2, active7: 3, active30: 4 });
    expect(report.people).toEqual({ food: 1, training: 1, weight: 1, post: 1, social: 1 });
    // Of the two accounts created in the range, only `a` ever did anything.
    expect(report.newAccountsActivated).toBe(1);
    expect(JSON.stringify(report)).not.toMatch(/"userId"|"a"|"old"/);
  });

  it('measures who came back: active on day N or later, among accounts old enough to tell', () => {
    const report = usageReport({
      today: TODAY,
      range: 30,
      totalAccounts: 5,
      signups: [
        { userId: 'stayed', day: '2026-10-01' },
        { userId: 'left', day: '2026-10-01' },
        { userId: 'week', day: '2026-11-10' },
        { userId: 'new', day: TODAY },
        { userId: 'ancient', day: '2026-01-01' }, // outside the 90-day window
      ],
      events: [
        ev('stayed', '2026-10-01'), ev('stayed', '2026-11-15'),
        ev('left', '2026-10-01'), // only on the day of sign-up
        ev('week', '2026-11-18'),
        ev('new', TODAY),
        ev('ancient', TODAY),
      ],
    });
    expect(report.retention).toEqual([
      { afterDays: 1, eligible: 3, returned: 2 },
      { afterDays: 7, eligible: 3, returned: 2 },
      { afterDays: 30, eligible: 2, returned: 1 },
    ]);
  });

  it('answers zeros for an empty app', () => {
    const report = usageReport({ today: TODAY, range: 7, totalAccounts: 0, signups: [], events: [] });
    expect(report).toMatchObject({ newAccounts: 0, activeToday: 0, active7: 0, active30: 0, newAccountsActivated: 0 });
    expect(report.days.every((day) => day.active === 0 && day.newAccounts === 0)).toBe(true);
    expect(report.retention.every((step) => step.eligible === 0 && step.returned === 0)).toBe(true);
  });
});

describe('visits and sign-up (LP-45)', () => {
  it('counts only the public pages, never the app\'s own screens', () => {
    expect(visitPage('/')).toBe('home');
    expect(visitPage('/pricing/')).toBe('pricing');
    expect(visitPage('/register')).toBe('register');
    expect(visitPage('/for-trainers')).toBe('trainers');
    expect(visitPage('/join')).toBe('join');
    expect(visitPage('/privacy')).toBe('legal');
    expect(visitPage('/@ana')).toBe('portal');
    expect(visitPage('/u/ana')).toBe('portal');
    expect(visitPage('/posts/6b0000000000000000000001')).toBe('post');
    for (const path of ['/nutrition', '/messages/ai', '/settings/numbers', '/posts/abc/edit', '/@ana/food']) expect(visitPage(path)).toBeUndefined();
  });

  it('groups where a visit came from by host only', () => {
    const own = ['lifeportal.one'];
    expect(visitSource(undefined, own)).toBe('direct');
    expect(visitSource('lifeportal.one', own)).toBe('direct');
    expect(visitSource('www.google.com', own)).toBe('search');
    expect(visitSource('duckduckgo.com', own)).toBe('search');
    expect(visitSource('l.instagram.com', own)).toBe('social');
    expect(visitSource('t.co', own)).toBe('social');
    expect(visitSource('web.whatsapp.com', own)).toBe('messaging');
    expect(visitSource('t.me', own)).toBe('messaging');
    expect(visitSource('apps.apple.com', own)).toBe('store');
    expect(visitSource('someblog.example', own)).toBe('other');
  });

  it('adds up visits by page, source and day, and the funnel, within the range', () => {
    const report = usageReport({
      today: '2026-12-10',
      range: 7,
      totalAccounts: 1,
      signups: [{ userId: 'a', day: '2026-12-09' }],
      events: [{ userId: 'a', day: '2026-12-09', kind: 'food' }],
      counts: [
        { day: '2026-12-09', metric: 'visit', key: 'home', count: 10 },
        { day: '2026-12-09', metric: 'visit', key: 'register', count: 4 },
        { day: '2026-12-10', metric: 'visit', key: 'home', count: 2 },
        { day: '2026-12-09', metric: 'source', key: 'search', count: 7 },
        { day: '2026-12-09', metric: 'codeSent', key: 'all', count: 2 },
        { day: '2026-11-01', metric: 'visit', key: 'home', count: 99 },
      ],
    });
    expect(report.visits).toMatchObject({ total: 16, byPage: { home: 12, register: 4, pricing: 0 }, bySource: { search: 7, direct: 0 } });
    expect(report.visits.days.find((day) => day.day === '2026-12-09')?.visits).toBe(14);
    expect(report.signupFunnel).toEqual({ registerVisits: 4, codesSent: 2, accounts: 1, activated: 1 });
  });
});


describe('arrival (spec 059)', () => {
  it('reads campaign tags in a safe short form, and a paid medium as a paid visit', () => {
    expect(arrivalFrom('?utm_source=Meta&utm_medium=cpc&utm_campaign=NZ Hook A!', 'l.facebook.com')).toEqual({ group: 'paid', source: 'meta', medium: 'cpc', campaign: 'nz-hook-a' });
    expect(arrivalFrom('', 'www.google.com')).toEqual({ group: 'search' });
    expect(arrivalFrom('?utm_source=newsletter', undefined)).toEqual({ group: 'direct', source: 'newsletter' });
    expect(cleanTag('x'.repeat(60))).toHaveLength(40);
    expect(cleanTag('  !!  ')).toBeUndefined();
    expect(campaignKey({ source: 'meta' })).toBe('meta|-');
  });
});

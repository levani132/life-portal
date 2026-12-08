import {
  CONSENT_KEY,
  CONSENT_VERSION,
  consentApplies,
  consentPath,
  getConsent,
  marketingAllowed,
  onConsentChange,
  onConsentOpen,
  onMarketingConsent,
  openConsentSettings,
  parseConsent,
  setConsent,
} from './consent';

const NOW = new Date('2026-12-08T10:00:00Z');

afterEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute('data-app');
  document.documentElement.removeAttribute('data-native');
});

describe('stored choice', () => {
  it('is none until made, then reads back with its version and day', () => {
    expect(getConsent(NOW)).toBeNull();
    expect(setConsent(false, NOW)).toEqual({ v: CONSENT_VERSION, marketing: false, at: '2026-12-08' });
    expect(JSON.parse(localStorage.getItem(CONSENT_KEY) ?? '')).toEqual({ v: CONSENT_VERSION, marketing: false, at: '2026-12-08' });
    expect(getConsent(NOW)).toEqual({ v: CONSENT_VERSION, marketing: false, at: '2026-12-08' });
  });

  it('ignores what it cannot trust: junk, another version, a bad day, a pre-ticked guess', () => {
    for (const raw of ['nope', '{}', 'null', '[]', JSON.stringify({ v: 0, marketing: true, at: '2026-12-08' }), JSON.stringify({ v: CONSENT_VERSION, marketing: 'yes', at: '2026-12-08' }), JSON.stringify({ v: CONSENT_VERSION, marketing: true, at: '8 Dec' })]) {
      expect(parseConsent(raw, NOW)).toBeNull();
    }
  });

  it('asks again after a year, and distrusts a day in the future', () => {
    const at = (d: string) => JSON.stringify({ v: CONSENT_VERSION, marketing: true, at: d });
    expect(parseConsent(at('2025-12-09'), NOW)?.marketing).toBe(true);
    expect(parseConsent(at('2025-12-08'), NOW)).toBeNull();
    expect(parseConsent(at('2026-12-09'), NOW)).toBeNull();
  });
});

describe('where it applies', () => {
  it('applies on the website, never in the native apps', () => {
    expect(consentApplies()).toBe(true);
    document.documentElement.setAttribute('data-app', '');
    expect(consentApplies()).toBe(false);
    document.documentElement.removeAttribute('data-app');
    document.documentElement.setAttribute('data-native', 'ios');
    expect(consentApplies()).toBe(false);
  });

  it('knows the public website pages', () => {
    for (const path of ['/', '/login', '/register/', '/pricing', '/privacy', '/for-trainers', '/join', '/join/ana']) expect(consentPath(path)).toBe(true);
    for (const path of ['/nutrition', '/messages', '/settings', '/joinery', '/@ana']) expect(consentPath(path)).toBe(false);
  });
});

describe('marketing consent', () => {
  it('is allowed only after Accept, and never in the apps', () => {
    expect(marketingAllowed(NOW)).toBe(false);
    setConsent(false, NOW);
    expect(marketingAllowed(NOW)).toBe(false);
    setConsent(true);
    expect(marketingAllowed()).toBe(true);
    document.documentElement.setAttribute('data-native', 'android');
    expect(marketingAllowed()).toBe(false);
  });

  it('runs the callback at once when already given', () => {
    setConsent(true);
    const loaded = jest.fn();
    onMarketingConsent(loaded);
    expect(loaded).toHaveBeenCalledTimes(1);
  });

  it('waits for Accept, runs once, and not for "Only necessary"', () => {
    const loaded = jest.fn();
    onMarketingConsent(loaded);
    setConsent(false);
    expect(loaded).not.toHaveBeenCalled();
    setConsent(true);
    setConsent(true);
    expect(loaded).toHaveBeenCalledTimes(1);
  });

  it('can be cancelled, and never runs in the apps', () => {
    const cancelled = jest.fn();
    onMarketingConsent(cancelled)();
    setConsent(true);
    expect(cancelled).not.toHaveBeenCalled();

    localStorage.clear();
    document.documentElement.setAttribute('data-app', '');
    const inApp = jest.fn();
    onMarketingConsent(inApp);
    setConsent(true);
    expect(inApp).not.toHaveBeenCalled();
  });

  it('hears a choice made in another tab', () => {
    const loaded = jest.fn();
    const changes = jest.fn();
    onMarketingConsent(loaded);
    const stop = onConsentChange(changes);
    localStorage.setItem(CONSENT_KEY, JSON.stringify({ v: CONSENT_VERSION, marketing: true, at: new Date().toISOString().slice(0, 10) }));
    window.dispatchEvent(new StorageEvent('storage', { key: CONSENT_KEY }));
    expect(loaded).toHaveBeenCalledTimes(1);
    expect(changes).toHaveBeenCalledWith(expect.objectContaining({ marketing: true }));
    stop();
  });
});

it('a "Cookie settings" link asks the banner to open', () => {
  const open = jest.fn();
  const stop = onConsentOpen(open);
  openConsentSettings();
  expect(open).toHaveBeenCalledTimes(1);
  stop();
  openConsentSettings();
  expect(open).toHaveBeenCalledTimes(1);
});

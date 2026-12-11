import { storeDevice, storeLinks } from './store-buttons';

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const CHROME_IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1';
const IPAD_OS = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
const ANDROID = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

const APP = 'https://apps.apple.com/app/id1';
const PLAY = 'https://play.google.com/store/apps/details?id=one.lifeportal.app';

describe('store buttons on /join (LP-342)', () => {
  it('tells iPhone, iPad (also iPadOS posing as a Mac), Android and the rest apart', () => {
    expect(storeDevice(IPHONE, 5)).toBe('ios');
    expect(storeDevice(CHROME_IPHONE, 5)).toBe('ios');
    expect(storeDevice(IPAD_OS, 5)).toBe('ios');
    expect(storeDevice(IPAD_OS, 0)).toBe('other');
    expect(storeDevice(ANDROID, 5)).toBe('android');
    expect(storeDevice(WINDOWS, 0)).toBe('other');
  });

  it('shows the device’s own store, both elsewhere, only those with a link, none in the apps', () => {
    const both = { appStoreUrl: APP, playStoreUrl: PLAY, native: false };
    expect(storeLinks({ ...both, device: 'ios' }).map((l) => l.store)).toEqual(['appStore']);
    expect(storeLinks({ ...both, device: 'android' }).map((l) => l.store)).toEqual(['play']);
    expect(storeLinks({ ...both, device: 'other' }).map((l) => l.store)).toEqual(['appStore', 'play']);
    expect(storeLinks({ ...both, device: 'other', playStoreUrl: undefined }).map((l) => l.store)).toEqual(['appStore']);
    expect(storeLinks({ native: false, device: 'android', appStoreUrl: APP })).toEqual([]);
    expect(storeLinks({ ...both, device: 'ios', native: true })).toEqual([]);
  });
});

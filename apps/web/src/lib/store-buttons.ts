/**
 * LP-342: which app store buttons `/join` shows. The App Store on an iPhone, iPad or iPod (iPadOS
 * Safari says "Macintosh", so a Mac with a touch screen counts as an iPad), Google Play on Android,
 * both on anything else. Only stores whose link is set, and none inside the native apps.
 * Pure, so the page decides after mount (the user agent is known only in the browser).
 */
export type StoreDevice = 'ios' | 'android' | 'other';
export interface StoreLink {
  store: 'appStore' | 'play';
  url: string;
}

export function storeDevice(userAgent: string, maxTouchPoints: number): StoreDevice {
  if (/iPhone|iPad|iPod/i.test(userAgent)) return 'ios';
  if (/Android/i.test(userAgent)) return 'android';
  if (/Macintosh/i.test(userAgent) && maxTouchPoints > 1) return 'ios';
  return 'other';
}

export function storeLinks(opts: { device: StoreDevice; native: boolean; appStoreUrl?: string; playStoreUrl?: string }): StoreLink[] {
  if (opts.native) return [];
  const links: StoreLink[] = [];
  if (opts.appStoreUrl && opts.device !== 'android') links.push({ store: 'appStore', url: opts.appStoreUrl });
  if (opts.playStoreUrl && opts.device !== 'ios') links.push({ store: 'play', url: opts.playStoreUrl });
  return links;
}

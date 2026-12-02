import { wantsBundle, type BundleManifest } from './live-update';

const latest: BundleManifest = { id: '202612021530-abc1234', url: '/app-bundles/202612021530-abc1234.zip', sha256: 'a'.repeat(64), minNativeBuild: 3 };
const state = { running: '202612011200-0000000', current: null, next: null, nativeBuild: 5 };

describe('wantsBundle (LP-130)', () => {
  it('fetches a newer bundle this native build can run', () => {
    expect(wantsBundle(latest, state)).toBe(true);
  });
  it('skips the bundle already running, current or waiting for the next start', () => {
    expect(wantsBundle(latest, { ...state, running: latest.id })).toBe(false);
    expect(wantsBundle(latest, { ...state, current: latest.id })).toBe(false);
    expect(wantsBundle(latest, { ...state, next: latest.id })).toBe(false);
  });
  it('waits for the store update when the bundle needs a newer native build', () => {
    expect(wantsBundle(latest, { ...state, nativeBuild: 2 })).toBe(false);
    expect(wantsBundle(latest, { ...state, nativeBuild: Number('x') })).toBe(false);
  });
  it('ignores a manifest without a proper hash', () => {
    expect(wantsBundle({ ...latest, sha256: 'nope' }, state)).toBe(false);
    expect(wantsBundle(null, state)).toBe(false);
  });
});

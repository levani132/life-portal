import { openVault, reopenEmptyVault, resetVaultForTests, vaultGet, vaultOpen, vaultOpenedEmpty, vaultRemove, vaultSet, vaultSettled } from './token-vault';

function fakeStore(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: async (key: string) => data.get(key) ?? null,
    setItem: async (key: string, value: string) => void data.set(key, value),
    removeItem: async (key: string) => void data.delete(key),
  };
}

const asNative = (on: boolean) => {
  (window as unknown as { Capacitor?: unknown }).Capacitor = on ? { isNativePlatform: () => true, getPlatform: () => 'ios', isPluginAvailable: () => true } : undefined;
};

afterEach(() => {
  asNative(false);
  localStorage.clear();
  resetVaultForTests();
});

it('stays closed in a browser', async () => {
  resetVaultForTests(fakeStore());
  await openVault();
  expect(vaultOpen()).toBe(false);
});

it('moves tokens a previous version left in web storage into the vault, and deletes them there', async () => {
  asNative(true);
  const store = fakeStore();
  resetVaultForTests(store);
  localStorage.setItem('lp.accessToken', 'a1');
  localStorage.setItem('lp.refreshToken', 'r1');
  await openVault();
  expect(vaultOpen()).toBe(true);
  expect(vaultGet('lp.refreshToken')).toBe('r1');
  expect(store.data.get('lp.accessToken')).toBe('a1');
  expect(localStorage.getItem('lp.accessToken')).toBeNull();
  expect(localStorage.getItem('lp.refreshToken')).toBeNull();
});

it('prefers the vault, and writes changes back in order', async () => {
  asNative(true);
  const store = fakeStore({ 'lp.refreshToken': 'kept' });
  resetVaultForTests(store);
  await openVault();
  expect(vaultGet('lp.refreshToken')).toBe('kept');
  vaultSet('lp.refreshToken', 'new');
  vaultRemove('lp.refreshToken');
  expect(vaultGet('lp.refreshToken')).toBeNull();
  await vaultSettled();
  expect(store.data.has('lp.refreshToken')).toBe(false);
});

it('keeps web storage when the secure store cannot be read (an old app build)', async () => {
  asNative(true);
  resetVaultForTests({
    getItem: async () => {
      throw new Error('not implemented');
    },
    setItem: async () => undefined,
    removeItem: async () => undefined,
  });
  localStorage.setItem('lp.refreshToken', 'r1');
  await openVault();
  expect(vaultOpen()).toBe(false);
  expect(localStorage.getItem('lp.refreshToken')).toBe('r1');
});

it('prefers tokens in web storage, which are newer than a vault a start gave up on', async () => {
  asNative(true);
  const store = fakeStore({ 'lp.refreshToken': 'old' });
  resetVaultForTests(store);
  localStorage.setItem('lp.refreshToken', 'new');
  await openVault();
  expect(vaultGet('lp.refreshToken')).toBe('new');
  expect(store.data.get('lp.refreshToken')).toBe('new');
});

it('starts the app anyway when the secure store never answers, and ignores a late answer', async () => {
  jest.useFakeTimers();
  asNative(true);
  let answer: (value: string | null) => void = () => undefined;
  resetVaultForTests({
    getItem: () => new Promise<string | null>((resolve) => (answer = resolve)),
    setItem: async () => undefined,
    removeItem: async () => undefined,
  });
  localStorage.setItem('lp.refreshToken', 'r1');
  const opened = openVault();
  jest.advanceTimersByTime(3000);
  await opened;
  expect(vaultOpen()).toBe(false);
  answer(null);
  await Promise.resolve();
  await Promise.resolve();
  expect(vaultOpen()).toBe(false);
  expect(localStorage.getItem('lp.refreshToken')).toBe('r1');
  jest.useRealTimers();
});

it('never touches a secure store this app build does not have (it would loop until the page crashes)', async () => {
  (window as unknown as { Capacitor?: unknown }).Capacitor = { isNativePlatform: () => true, getPlatform: () => 'ios', isPluginAvailable: () => false };
  const getItem = jest.fn();
  resetVaultForTests({ getItem, setItem: jest.fn(), removeItem: jest.fn() });
  localStorage.setItem('lp.refreshToken', 'r1');
  await openVault();
  expect(getItem).not.toHaveBeenCalled();
  expect(vaultOpen()).toBe(false);
  expect(localStorage.getItem('lp.refreshToken')).toBe('r1');
});

// LP-314: a start with the phone locked read nothing from the Keychain and opened signed out.
it('re-saves tokens kept before the access change once, so a locked phone can read them', async () => {
  asNative(true);
  const store = fakeStore({ 'lp.accessToken': 'a1', 'lp.refreshToken': 'r1' });
  const writes: string[] = [];
  resetVaultForTests({ ...store, setItem: async (key, value) => void (writes.push(key), store.data.set(key, value)) });
  await openVault();
  expect(writes.sort()).toEqual(['lp.accessToken', 'lp.refreshToken']);
  expect(vaultGet('lp.refreshToken')).toBe('r1');
  resetVaultForTests({ ...store, setItem: async (key, value) => void (writes.push(key), store.data.set(key, value)) });
  await openVault();
  expect(writes).toHaveLength(2);
});

it('reads an empty vault again on coming back, and finds a session a locked start missed', async () => {
  asNative(true);
  const store = fakeStore();
  resetVaultForTests(store);
  await openVault();
  expect(vaultOpenedEmpty()).toBe(true);
  expect(await reopenEmptyVault()).toBe(false);
  store.data.set('lp.accessToken', 'a1');
  store.data.set('lp.refreshToken', 'r1');
  expect(await reopenEmptyVault()).toBe(true);
  expect(vaultGet('lp.refreshToken')).toBe('r1');
  expect(vaultOpenedEmpty()).toBe(false);
  expect(await reopenEmptyVault()).toBe(false);
});

it('never replaces tokens signed in with since the vault opened empty', async () => {
  asNative(true);
  const store = fakeStore();
  resetVaultForTests(store);
  await openVault();
  vaultSet('lp.refreshToken', 'fresh');
  store.data.set('lp.refreshToken', 'stale');
  expect(await reopenEmptyVault()).toBe(false);
  expect(vaultGet('lp.refreshToken')).toBe('fresh');
});

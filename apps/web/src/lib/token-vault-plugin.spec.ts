/**
 * The boot hang (2026-12-03): a Capacitor plugin answers every property, `then` included, so an
 * async function must never return the plugin itself. This stands in a plugin that behaves so.
 */
const never = () => new Promise(() => undefined);
const values = new Map<string, string>();
jest.mock('@aparajita/capacitor-secure-storage', () => ({
  SecureStorage: new Proxy(
    {},
    {
      get: (_target, name) => {
        if (name === 'getItem') return async (key: string) => values.get(key) ?? null;
        if (name === 'setItem') return async (key: string, value: string) => void values.set(key, value);
        if (name === 'removeItem') return async (key: string) => void values.delete(key);
        return never;
      },
    },
  ),
}));

import { openVault, resetVaultForTests, vaultGet, vaultOpen } from './token-vault';

it('opens with a plugin that answers `then` like any method', async () => {
  (window as unknown as { Capacitor?: unknown }).Capacitor = { isNativePlatform: () => true, getPlatform: () => 'ios', isPluginAvailable: () => true };
  resetVaultForTests();
  values.set('lp.refreshToken', 'kept');
  await openVault();
  expect(vaultOpen()).toBe(true);
  expect(vaultGet('lp.refreshToken')).toBe('kept');
});

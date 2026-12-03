'use client';

import { nativePlatform } from './native';

/**
 * LP-142: in the native app the session's tokens live in the iPhone's Keychain or Android's
 * Keystore (`@aparajita/capacitor-secure-storage`), never in the web view's storage, which is
 * plain files any backup or a rooted phone can read. The secure store is asynchronous and the
 * token reads in `api.ts` are not, so the tokens are loaded once, before the session is restored
 * (`openVault()`, awaited by `AuthProvider`), and kept in memory; every change is written back.
 *
 * Tokens a previous version left in web storage move into the vault on the first start and are
 * deleted from web storage. In a browser the vault is never opened and nothing changes.
 */
export const VAULT_KEYS = ['lp.accessToken', 'lp.refreshToken'] as const;

let memory: Map<string, string> | null = null;
let opening: Promise<void> | null = null;

type SecureStore = {
  getItem: (key: string) => Promise<string | null>;
  setItem: (key: string, value: string) => Promise<void>;
  removeItem: (key: string) => Promise<void>;
};

let store: SecureStore | null = null;
/** Writes in order, so a quick set-then-clear never lands the other way round. */
let writes: Promise<unknown> = Promise.resolve();

async function secureStore(): Promise<SecureStore> {
  if (store) return store;
  const { SecureStorage } = await import('@aparajita/capacitor-secure-storage');
  store = SecureStorage as unknown as SecureStore;
  return store;
}

/** Whether token reads and writes go to the vault (the native app, once opened). */
export function vaultOpen(): boolean {
  return memory !== null;
}

export function vaultGet(key: string): string | null {
  return memory?.get(key) ?? null;
}

export function vaultSet(key: string, value: string): void {
  memory?.set(key, value);
  writes = writes.then(() => secureStore().then((s) => s.setItem(key, value))).catch(() => undefined);
}

export function vaultRemove(key: string): void {
  memory?.delete(key);
  writes = writes.then(() => secureStore().then((s) => s.removeItem(key))).catch(() => undefined);
}

/**
 * Loads the tokens from the secure store. Resolves at once in a browser. If the store cannot be
 * read (an old app build without the plugin), the tokens stay in web storage as before: losing
 * the session would be worse than keeping it where it was.
 */
export function openVault(): Promise<void> {
  if (!nativePlatform()) return Promise.resolve();
  opening ??= (async () => {
    try {
      const secure = await secureStore();
      const loaded = new Map<string, string>();
      for (const key of VAULT_KEYS) {
        let value = await secure.getItem(key);
        const legacy = window.localStorage.getItem(key);
        if (!value && legacy) {
          await secure.setItem(key, legacy);
          value = legacy;
        }
        if (value) loaded.set(key, value);
      }
      memory = loaded;
      // Only once the vault holds them: nothing readable stays behind.
      for (const key of VAULT_KEYS) window.localStorage.removeItem(key);
    } catch {
      memory = null;
    }
  })();
  return opening;
}

/** For tests: forget the opened vault. */
export function resetVaultForTests(fake?: SecureStore): void {
  memory = null;
  opening = null;
  store = fake ?? null;
  writes = Promise.resolve();
}

/** For tests: resolves once every write so far has reached the store. */
export function vaultSettled(): Promise<unknown> {
  return writes;
}

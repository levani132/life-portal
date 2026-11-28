/**
 * The developer sees a person's email and how they sign in, and sets a temporary password on
 * their request (owner, 2026-11-29): the old password stops working, every session ends, the
 * security log records it. Nobody else may, the rules still apply, and never on the developer.
 */
import type { AdminAccountsPage } from '@life-portal/shared-types';
import { CONFIG } from '../apps/api/src/config/configuration';
import { startApi, type TestApi } from './harness';

let api: TestApi;
beforeAll(async () => {
  api = await startApi();
});
afterAll(() => api?.close());

describe('a temporary password set by the developer', () => {
  it('shows the email, replaces the password, signs out and is logged; for the developer only', async () => {
    const owner = await api.account('owner');
    const ana = await api.account('ana');
    api.app.get<{ developerUserId?: string }>(CONFIG).developerUserId = owner.id;

    const listed = (await api.call<AdminAccountsPage>(owner, 'GET', `/people-admin?kind=people&q=${encodeURIComponent(ana.email.slice(0, 8))}`)).body;
    const row = listed.accounts.find((account) => account.id === ana.id);
    expect(row).toMatchObject({ email: ana.email, signIn: ['password'] });
    expect(JSON.stringify(listed)).not.toContain('$2');

    expect((await api.call(ana, 'POST', `/auth/accounts/${owner.id}/password`, { password: 'Temporary-2026' })).status).toBe(403);
    expect((await api.call(owner, 'POST', `/auth/accounts/${ana.id}/password`, { password: 'Password' })).status).toBe(400);
    expect((await api.call(owner, 'POST', `/auth/accounts/${owner.id}/password`, { password: 'Temporary-2026' })).status).toBe(400);
    expect((await api.call(owner, 'POST', `/auth/accounts/${ana.id}/password`, { password: 'Temporary-2026' })).status).toBe(200);

    // Signed out everywhere: the old session's refresh no longer works, and the old password fails.
    expect((await api.call(null, 'POST', '/auth/refresh', { refreshToken: ana.refreshToken })).status).toBeGreaterThanOrEqual(400);
    expect((await api.call(null, 'POST', '/auth/login', { email: ana.email, password: 'not-the-old-one' })).status).toBe(401);
    expect((await api.call(null, 'POST', '/auth/login', { email: ana.email, password: 'Temporary-2026' })).status).toBeLessThan(300);
    expect(await api.db.collection('security_events').countDocuments({ userId: ana.id, type: 'password_set_by_admin' })).toBe(1);
  });
});

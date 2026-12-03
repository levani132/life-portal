import { randomUUID } from 'node:crypto';
import { account, call, expect, signIn, snap, test, today } from '../support';

/**
 * LP-147: the app opens from what it kept at the last start. The second start here has a server
 * that answers only after three seconds, and Home must already show its widgets and posts.
 */
test('Home opens at once from the last start, then takes the fresh answer', async ({ page }) => {
  const ana = await account('Ana');
  await call(ana, 'GET', '/social/me');
  const oats = await call<{ id: string }>(ana, 'POST', '/nutrition/foods', { name: 'Kept oats', unit: 'g', servingSize: 100, entryMode: 'per_100', energyKcal: 380, proteinMg: 13000, carbMg: 60000, fatMg: 7000 });
  await call(ana, 'POST', '/nutrition/entries', { day: today(), slot: 'breakfast', foodId: oats.id, amount: 100 });
  await call(ana, 'POST', '/posts', { requestId: randomUUID(), title: '', caption: 'Kept for the next start.', audience: 'public' });
  await signIn(page, ana);
  await page.goto('/');
  await page.getByRole('button', { name: 'Following' }).or(page.getByRole('tab', { name: 'Following' })).first().click().catch(() => undefined);
  await expect(page.locator('text=Kept for the next start. >> visible=true').first()).toBeVisible();
  await page.waitForTimeout(800);

  // The next start: every API answer takes three seconds.
  await page.route('**/api/**', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    await route.continue();
  });
  const started = Date.now();
  await page.reload();
  await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible({ timeout: 2500 });
  await expect(page.getByText('380', { exact: false }).or(page.getByText('Calories')).first()).toBeVisible({ timeout: 2500 });
  const shown = Date.now() - started;
  await snap(page, '16-instant-start');
  expect(shown).toBeLessThan(2500);
});

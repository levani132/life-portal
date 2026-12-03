import { account, call, expect, signIn, snap, test } from '../support';

/**
 * Owner, 2026-12-02: your wallpaper is behind every tab (Home, Messages, Search, your portal), as
 * one shared picture, so switching tabs never waits for it to be drawn again (it showed about
 * 0.1 s late after a switch). The picture must already be uncovered in the same frame the tab shows.
 */
test('one wallpaper sits behind every tab and is already showing when a tab opens', async ({ page }) => {
  const ana = await account('Ana');
  const beka = await account('Beka');
  await call(ana, 'GET', '/social/me');
  await call(beka, 'GET', '/social/me');
  await call(ana, 'PUT', `/social/connections/${beka.id}`, { action: 'request' });
  await call(beka, 'PUT', `/social/connections/${ana.id}`, { action: 'accept' });
  const { id: conversation } = await call<{ id: string }>(ana, 'POST', '/messages/conversations', { userId: beka.id });
  await call(beka, 'POST', `/messages/conversations/${conversation}/messages`, { text: 'Lunch tomorrow?' }).catch(() => undefined);
  await call(ana, 'PUT', '/social/me/wallpaper', { preset: 'dusk' });
  await signIn(page, ana);
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-wallpaper', 'band');
  // Marked, to prove the very same picture is kept (a new one would be decoded and drawn again).
  await page.locator('[data-wallpaper-layer] img').evaluate((img) => img.setAttribute('data-kept', 'yes'));

  const tab = (name: string) => page.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name });
  for (const [name, path, shot] of [
    ['Messages', '/messages', '15-messages-wallpaper'],
    ['Search', '/search', '15-search-wallpaper'],
  ] as const) {
    await tab(name).click();
    await expect(page).toHaveURL(new RegExp(`${path}$`));
    await expect(page.locator('html')).toHaveAttribute('data-wallpaper', 'band');
    await snap(page, shot);
    await page.emulateMedia({ colorScheme: 'dark' });
    await snap(page, `${shot}-dark`);
    await page.emulateMedia({ colorScheme: 'light' });
  }
  // A tab that slides in during a swipe brings only its content: no sheet of colour over the picture.
  const sheets = await page.locator('[data-tab-panel]').evaluateAll((panels) => panels.map((panel) => getComputedStyle(panel).backgroundColor));
  expect(sheets.every((colour) => colour === 'rgba(0, 0, 0, 0)' || colour === 'transparent')).toBe(true);
  // One picture for all of them, never covered while a tab with it is shown.
  await expect(page.locator('[data-wallpaper-layer]')).toHaveCount(1);
  const uncoveredWhenShown = await page.evaluate(async () => {
    const layer = document.querySelector('[data-wallpaper-layer]') as HTMLElement;
    const link = Array.from(document.querySelectorAll('nav[aria-label="Main navigation"] a')).find((a) => a.textContent?.includes('Home')) as HTMLElement;
    link.click();
    // The next frame after the tab switch: the picture must already be on.
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return layer.dataset.wallpaperLayer;
  });
  expect(uncoveredWhenShown).toBe('on');
  await expect(page.locator('[data-wallpaper-layer]')).toHaveCount(1);
  await expect(page.locator('[data-wallpaper-layer] img')).toHaveAttribute('data-kept', 'yes');
});

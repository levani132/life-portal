import { account, call, expect, signIn, test } from '../support';

/**
 * An account with no friends yet, the first thing every new person is. The friends row in
 * Messages hides itself then; a hook placed after that early return crashed the whole app
 * (React #300) for everyone without friends (LP-265, 2026-12-07). Phone and desktop.
 */
for (const [size, viewport, mobile] of [
  ['phone', { width: 390, height: 844 }, true],
  ['desktop', { width: 1440, height: 900 }, false],
] as const) {
  test.describe(size, () => {
    test.use({ viewport, isMobile: mobile, hasTouch: mobile, ...(mobile ? {} : { userAgent: 'Mozilla/5.0 (Macintosh) Chrome/131.0.0.0 Safari/537.36' }) });
    test(`a person with no friends opens Messages, Home and Settings without a crash (${size})`, async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      const ana = await account('Ana');
      await call(ana, 'GET', '/social/me');
      await signIn(page, ana);
      for (const path of ['/messages', '/', '/settings', '/messages']) {
        await page.goto(path);
        await page.waitForTimeout(1200);
        await expect(page.getByText('Application error')).toHaveCount(0);
      }
      expect(errors).toEqual([]);
    });
  });
}

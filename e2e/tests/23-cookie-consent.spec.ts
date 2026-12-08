import AxeBuilder from '@axe-core/playwright';
import { account, expect, signIn, snap, test } from '../support';

// LP-290: the cookie choice is asked on the public website pages, signed out only.
test.use({ consentChosen: false });

test('asks on a public page, with two equal choices, and stays answered', async ({ page }) => {
  await page.goto('/register');
  const banner = page.getByRole('region', { name: 'Cookie choice' });
  await expect(banner).toBeVisible();
  await expect(banner.getByRole('button', { name: 'Accept' })).toBeVisible();
  await expect(banner.getByRole('button', { name: 'Only necessary' })).toBeVisible();
  await expect(banner.getByRole('checkbox')).toHaveCount(0);
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await snap(page, colorScheme === 'light' ? '23-cookie-banner' : '23-cookie-banner-dark');
    const axe = await new AxeBuilder({ page }).include('[aria-label="Cookie choice"]').withTags(['wcag2a', 'wcag2aa']).analyze();
    expect(axe.violations.map((violation) => violation.id)).toEqual([]);
  }
  await page.emulateMedia({ colorScheme: 'light' });

  // At the foot of the page the sign-up button sits above the bar, never under it.
  const create = page.getByRole('button', { name: 'Create account' });
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const button = await create.boundingBox();
  const bar = await banner.boundingBox();
  expect(button && bar && button.y + button.height <= bar.y).toBe(true);

  await banner.getByRole('button', { name: 'Only necessary' }).click();
  await expect(banner).toBeHidden();
  const stored = await page.evaluate(() => JSON.parse(window.localStorage.getItem('lp.consent') ?? 'null'));
  expect(stored).toMatchObject({ v: 1, marketing: false });

  await page.goto('/pricing');
  await expect(page.getByRole('heading', { name: 'Plus', exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Cookie choice' })).toHaveCount(0);

  // Cookie settings, at the foot of the public pages, asks again.
  await page.getByRole('button', { name: 'Cookie settings' }).click();
  await page.getByRole('region', { name: 'Cookie choice' }).getByRole('button', { name: 'Accept' }).click();
  await expect(page.getByRole('region', { name: 'Cookie choice' })).toHaveCount(0);
  expect(await page.evaluate(() => JSON.parse(window.localStorage.getItem('lp.consent') ?? 'null'))).toMatchObject({ marketing: true });
});

test('is not asked once signed in', async ({ page }) => {
  const ana = await account('Ana');
  await signIn(page, ana);
  await page.goto('/');
  await expect(page.getByRole('navigation').first()).toBeVisible();
  await page.goto('/pricing');
  await expect(page.getByRole('heading', { name: 'Plus', exact: true })).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.getByRole('region', { name: 'Cookie choice' })).toHaveCount(0);
});

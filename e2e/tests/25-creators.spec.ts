import { account, expect, signIn, snap, test } from '../support';

/**
 * LP-279 (spec 063): the creators page. Signed out it explains the program and asks to sign in
 * or create an account; signed in it takes one application and then shows it as waiting.
 */
test('explains the program, takes an application and shows it waiting', async ({ page }) => {
  await page.goto('/creators');
  await expect(page.getByRole('heading', { level: 1, name: /Create for/ })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Sign in or create an account to apply' })).toBeVisible();
  await expect(page.getByRole('link', { name: /sign in/ })).toHaveAttribute('href', '/login?next=/creators');
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await snap(page, colorScheme === 'light' ? '25-creators' : '25-creators-dark');
  }
  await page.emulateMedia({ colorScheme: 'light' });

  const ana = await account('Ana Creator');
  await signIn(page, ana);
  await page.goto('/creators');
  await expect(page.getByRole('heading', { name: 'Apply' })).toBeVisible();
  await page.getByLabel('Your name or email on Trybe').fill('ana@example.com');
  await page.getByRole('button', { name: 'Send my application' }).click();
  await expect(page.getByText('Give at least one of your Instagram, TikTok or YouTube handles.')).toBeVisible();
  await page.getByLabel('TikTok').fill('@ana.eats');
  await page.getByRole('button', { name: 'Send my application' }).click();
  await expect(page.getByRole('heading', { name: 'Your application is waiting' })).toBeVisible();
  await expect(page.getByText('TikTok @ana.eats')).toBeVisible();
  await snap(page, '25-creators-pending');
});

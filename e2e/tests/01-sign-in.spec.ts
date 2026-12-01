import { account, db, expect, signIn, snap, test } from '../support';

test('signs in through the form and lands on Home', async ({ page }) => {
  const ana = await account('Ana');
  await page.goto('/login');
  await snap(page, '01-login');
  await page.getByLabel('Email').fill(ana.email);
  await page.getByLabel('Password').fill(ana.password);
  await page.getByRole('button', { name: /sign in|log in/i }).click();
  await expect(page).toHaveURL(/localhost:4200\/(\?.*)?$/);
  // The tab bar is the app's own chrome: if it shows, the shell loaded.
  await expect(page.getByRole('navigation').first()).toBeVisible();
  await snap(page, '01-home');
});

test('onboarding shows no tab bar', async ({ page }) => {
  const ana = await account('Ana');
  // A new person who has not finished or skipped setup.
  await (await db()).collection('user_settings').updateOne({ userId: ana.id }, { $set: { setupDismissed: false } });
  await signIn(page, ana);
  await page.goto('/');
  await expect(page).toHaveURL(/\/setup/);
  await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeHidden();
  await snap(page, '01-setup');
});

test('the pricing page is public, with the reseller named', async ({ page }) => {
  await page.goto('/pricing');
  // The plans and the yearly price, whatever the page looks like.
  await expect(page.getByRole('heading', { name: 'Plus', exact: true })).toBeVisible();
  await expect(page.getByText(/\$79\.99/).first()).toBeVisible();
  await snap(page, '01-pricing');
  await expect(page.getByText(/online reseller Paddle\.com/)).toBeVisible();
  await page.getByRole('link', { name: 'Terms' }).first().click();
  await expect(page.getByRole('heading', { name: '7. Free, Plus and paying' })).toBeVisible();
});

// LP-108: on an iPhone Pro Max installed as an app (956 pt tall, about 68 pt of it the status
// bar's inset), the sign-in page fits without a scroll.
test('the sign-in page fits a Pro Max screen without scrolling', async ({ page }) => {
  await page.setViewportSize({ width: 440, height: 956 - 68 });
  await page.goto('/login');
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight);
  expect(overflow).toBeLessThanOrEqual(0);
});

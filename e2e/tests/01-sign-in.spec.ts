import { randomUUID } from 'node:crypto';
import { account, db, expect, signIn, signupCode, snap, test } from '../support';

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
  // Owner, 2026-12-03: modules, who sees them and their order on Home are one first step.
  await expect(page.getByRole('heading', { name: 'Your modules' })).toBeVisible();
  await expect(page.getByLabel('Food audience')).toBeVisible();
  await snap(page, '01-setup');
  await page.emulateMedia({ colorScheme: 'dark' });
  await snap(page, '01-setup-dark');
  await page.emulateMedia({ colorScheme: 'light' });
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

// LP-48: sign-up asks for the emailed code, and answers a registered address the same way.
test('signs up with the code from the email', async ({ page }) => {
  const email = `new-${randomUUID().slice(0, 8)}@e2e.test`;
  await page.goto('/register');
  await page.getByRole('checkbox').check();
  await page.getByLabel('Name').fill('Nino');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(`pw-${randomUUID()}`);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await snap(page, '01-signup-code');
  await page.getByLabel('Code').fill(await signupCode(email));
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page).not.toHaveURL(/\/register/);
  expect(await (await db()).collection('users').countDocuments({ email, emailVerifiedAt: { $type: 'date' } })).toBe(1);
});

test('a registered address gets the same "check your email" answer', async ({ page }) => {
  const ana = await account('Ana');
  await page.goto('/register');
  await page.getByRole('checkbox').check();
  await page.getByLabel('Name').fill('Someone');
  await page.getByLabel('Email').fill(ana.email);
  await page.getByLabel('Password').fill(`pw-${randomUUID()}`);
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
});

/**
 * LP-243: signing back in straight after signing out (password autofill makes it a second) opened
 * a blank shell: the reads were "just asked" for the last account, so none was asked again.
 */
test('signing out and straight back in opens the portal', async ({ page }) => {
  const ana = await account('Ana');
  const fill = async () => {
    await page.getByLabel('Email').fill(ana.email);
    await page.getByLabel('Password').fill(ana.password);
    await page.getByRole('button', { name: /sign in/i }).last().click();
  };
  await page.goto('/login');
  await fill();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'));
  await page.goto('/menu');
  await page.getByRole('button', { name: 'Sign out' }).last().click();
  await page.waitForURL(/\/login/);
  await fill();
  await expect(page.getByRole('navigation').first()).toBeVisible({ timeout: 10_000 });
  await expect(page.getByText('Preparing your setup…')).toHaveCount(0);
});

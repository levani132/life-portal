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
  // LP-294: creators not on Trybe yet are walked into it; without NEXT_PUBLIC_TRYBE_PROGRAM_URL the link is Trybe's site.
  await expect(page.getByText('Not on Trybe yet? Creating a creator account is free.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Our program on Trybe' })).toHaveAttribute('href', process.env.NEXT_PUBLIC_TRYBE_PROGRAM_URL || 'https://jointrybe.com/auth/program-invite/cmxegj61g00050wlh5g67rmmo');
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await snap(page, colorScheme === 'light' ? '25-creators' : '25-creators-dark');
  }
  await page.emulateMedia({ colorScheme: 'light' });

  const ana = await account('Ana Creator');
  await signIn(page, ana);
  await page.goto('/creators');
  await expect(page.getByRole('heading', { name: 'Apply' })).toBeVisible();
  // LP-294: the Trybe name is optional, so it is left empty here.
  await expect(page.getByLabel('Your name or email on Trybe (optional)')).not.toHaveAttribute('required', '');
  await page.getByRole('button', { name: 'Send my application' }).click();
  await expect(page.getByText('Give at least one of your Instagram, TikTok or YouTube handles.')).toBeVisible();
  await page.getByLabel('TikTok').fill('@ana.eats');
  await page.getByRole('button', { name: 'Send my application' }).click();
  await expect(page.getByRole('heading', { name: 'Your application is waiting' })).toBeVisible();
  await expect(page.getByText('TikTok @ana.eats')).toBeVisible();
  // LP-344: the next steps, with progress, a big button to the program on Trybe and the link field.
  await expect(page.getByText('1 of 5 done')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Join on Trybe' })).toHaveAttribute('href', process.env.NEXT_PUBLIC_TRYBE_PROGRAM_URL || 'https://jointrybe.com/auth/program-invite/cmxegj61g00050wlh5g67rmmo');
  // LP-349: linking is automatic; a code is a fallback, and Trybe's own share page is explained.
  await expect(page.getByText('We link you automatically')).toBeVisible();
  await page.getByRole('button', { name: 'Did we send you a code?' }).click();
  await page.getByLabel('Your code').fill('https://jointrybe.com/s/cmxj7q18000040wi0jlu4d9rm');
  await page.getByRole('button', { name: 'Link', exact: true }).click();
  await expect(page.getByText(/That’s Trybe’s page for your video; we can’t read it/)).toBeVisible();
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await snap(page, colorScheme === 'light' ? '25-creators-pending' : '25-creators-pending-dark');
  }
});

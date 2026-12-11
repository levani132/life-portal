import { randomUUID } from 'node:crypto';
import { db, expect, signupCode, snap, test } from '../support';

/**
 * LP-287 (spec 062): the creator join page. Creating an account comes first and there is no App
 * Store link before it; with marketing consent Trybe's pixel loads (stubbed here) and its visitor
 * ID goes with the sign-up; after it, the web is offered (and, on an iPhone, the App Store once its link is set; LP-342).
 */
const vid = '3f1c2a9e-7b4d-4c1e-9a2b-5d6e7f8a9b0c';

test.use({ consentChosen: false });

test('signs up first, keeps the creator’s visitor ID, then offers the app', async ({ page }) => {
  let pixelLoads = 0;
  await page.route('https://track.lifeportal.one/pixel.js', (route) => {
    pixelLoads += 1;
    return route.fulfill({
      contentType: 'application/javascript',
      body: `document.cookie = 'ugc_vid_65fb0b3f-c2ce-45e8-8cbd-ee5aa0ece927=${vid}; path=/'; window.trybe = { getVisitorId: function () { return '${vid}'; } };`,
    });
  });
  await page.goto('/join?trybe=creator123');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Create your free account' })).toBeVisible();
  await expect(page.getByRole('link', { name: /iPhone app/ })).toHaveCount(0);
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await snap(page, colorScheme === 'light' ? '24-join' : '24-join-dark');
  }
  await page.emulateMedia({ colorScheme: 'light' });

  // Nothing from Trybe before the choice; "Accept" loads the pixel, and the address keeps its query.
  expect(pixelLoads).toBe(0);
  await page.getByRole('region', { name: 'Cookie choice' }).getByRole('button', { name: 'Accept' }).click();
  await expect.poll(() => pixelLoads).toBe(1);
  expect(page.url()).toContain('trybe=creator123');

  const email = `join-${randomUUID().slice(0, 8)}@e2e.test`;
  await page.getByRole('checkbox').nth(0).check();
  await page.getByRole('checkbox').nth(1).check();
  await page.getByLabel('Name').fill('Joan');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(`pw-${randomUUID()}`);
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByLabel('Code').fill(await signupCode(email));
  await page.getByRole('button', { name: 'Create account' }).click();

  // LP-342: this is an iPhone, so the App Store only, and only once NEXT_PUBLIC_APP_STORE_URL is
  // set; never Google Play here. The copy follows what is shown.
  if (process.env.NEXT_PUBLIC_APP_STORE_URL) {
    await expect(page.getByRole('link', { name: /Get the iPhone app/ })).toBeVisible();
    await expect(page.getByText('Use it in the app or right here on the web')).toBeVisible();
  } else {
    await expect(page.getByRole('link', { name: /iPhone app/ })).toHaveCount(0);
    await expect(page.getByText('Your account is ready.', { exact: true })).toBeVisible();
  }
  await expect(page.getByRole('link', { name: /Android app/ })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Continue on the web' })).toBeVisible();
  await expect(page).toHaveURL(/\/join$/);
  await snap(page, '24-join-done');
  const user = await (await db()).collection('users').findOne({ email });
  expect(user?.['attribution']).toMatchObject({ trybeVid: vid });
});

test('LP-341: without cookie consent, keeps the link’s code with the account and nothing on the device', async ({ page }) => {
  let pixelLoads = 0;
  await page.route('https://track.lifeportal.one/pixel.js', (route) => {
    pixelLoads += 1;
    return route.fulfill({ contentType: 'application/javascript', body: '' });
  });
  await page.goto('/join?trybe=creator456');
  await expect(page.getByRole('heading', { name: 'Create your free account' })).toBeVisible();
  await page.getByRole('region', { name: 'Cookie choice' }).getByRole('button', { name: 'Only necessary' }).click();

  const email = `join-${randomUUID().slice(0, 8)}@e2e.test`;
  await page.getByRole('checkbox').nth(0).check();
  await page.getByRole('checkbox').nth(1).check();
  await page.getByLabel('Name').fill('Noor');
  await page.getByLabel('Email').fill(email);
  await page.getByLabel('Password').fill(`pw-${randomUUID()}`);
  await page.getByRole('button', { name: 'Create account' }).click();
  await page.getByLabel('Code').fill(await signupCode(email));
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByRole('link', { name: 'Continue on the web' })).toBeVisible();

  expect(pixelLoads).toBe(0);
  const stored = await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('lp.trybe')));
  expect(stored).toEqual([]);
  expect((await page.context().cookies()).filter((cookie) => cookie.name.startsWith('ugc_vid'))).toEqual([]);
  const user = await (await db()).collection('users').findOne({ email });
  expect(user?.['attribution']).toMatchObject({ trybeCode: 'creator456' });
  expect(user?.['attribution']?.['trybeVid']).toBeUndefined();
});

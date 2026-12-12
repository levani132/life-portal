import { account, expect, signIn, snap, test } from '../support';

/**
 * LP-358: the creator video viewer on Menu → Creator, at phone and desk widths, light and dark.
 * Trybe cannot be reached from the test server, so the creator's numbers (`/creators/me/stats`),
 * the poster frames and the media link are answered in the browser; everything else is the real
 * app. The media link fails, as a `.mov` can, so the "can't play here" state is the one shown.
 */
const CANT_PLAY = 'This video can’t play here. Watch it in Trybe.';
const poster = (hue: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="640"><rect width="360" height="640" fill="hsl(${hue} 45% 55%)"/><circle cx="180" cy="260" r="70" fill="hsl(${hue} 45% 75%)"/></svg>`;

const STATS = {
  linked: true,
  bioLink: { name: 'ana_eats', url: 'https://lifeportal.one/c/ana_eats', canChange: true, counts: { visits: 12, signups: 3, trials: 2, paying: 1 } },
  totals: { visits: 40, signups: 9, trials: 5, paying: 2 },
  videos: [
    {
      code: '1e7a7b09',
      shareUrl: 'https://lifeportal.one/join?trybe=1e7a7b09',
      thumbnailUrl: 'https://cdn.jointrybe.com/e2e/one.svg',
      firstLine: 'I log every meal with one photo, and the coach tells me what to change.',
      platform: 'tiktok',
      submittedAt: '2026-12-11T16:37:46.478Z',
      counts: { visits: 30, signups: 7, trials: 4, paying: 2 },
    },
    {
      code: '26d6dea2',
      shareUrl: 'https://lifeportal.one/join?trybe=26d6dea2',
      thumbnailUrl: 'https://cdn.jointrybe.com/e2e/two.svg',
      firstLine: 'Leg day, set by set.',
      platform: 'instagram',
      submittedAt: '2026-12-10T10:00:00.000Z',
      counts: { visits: 10, signups: 2, trials: 1, paying: 0 },
    },
  ],
  bonuses: { sent: [], owed: [], waiting: [] },
  trybe: { earningsCents: 0, conversions: 0 },
  rateBp: 2000,
};

test('the video viewer: player and numbers, previous and next, phone and desk, light and dark', async ({ page }) => {
  const ana = await account('Ana Creator');
  await page.route('**/api/creators/me/stats**', (route) => route.fulfill({ json: STATS }));
  await page.route('**/api/creators/me/videos/*/media', (route) => route.fulfill({ status: 404, json: { statusCode: 404, code: 'NO_MEDIA', message: CANT_PLAY } }));
  await page.route('https://cdn.jointrybe.com/**', (route) =>
    route.fulfill({ contentType: 'image/svg+xml', body: poster(route.request().url().includes('two') ? 210 : 20) }),
  );
  await signIn(page, ana);
  await page.goto('/settings/creator');
  await expect(page.getByRole('heading', { name: 'Your videos', exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Open the video' }).first().click();
  const viewer = page.getByRole('dialog', { name: 'Video 1 of 2' });
  await expect(viewer).toBeVisible();
  await expect(viewer.getByText(CANT_PLAY)).toBeVisible();
  await expect(viewer.getByText('“I log every meal with one photo, and the coach tells me what to change.”')).toBeVisible();
  await expect(viewer.getByText('23%')).toBeVisible(); // sign-ups of visits, 7 of 30
  await expect(viewer.getByRole('button', { name: 'Previous video' })).toBeDisabled();
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await snap(page, colorScheme === 'light' ? '26-creator-viewer' : '26-creator-viewer-dark');
  }

  // Next, by the arrow and by the keyboard back.
  await viewer.getByRole('button', { name: 'Next video' }).click();
  await expect(page.getByRole('dialog', { name: 'Video 2 of 2' })).toBeVisible();
  await expect(page.getByRole('dialog').getByText('“Leg day, set by set.”')).toBeVisible();
  await page.keyboard.press('ArrowLeft');
  await expect(page.getByRole('dialog', { name: 'Video 1 of 2' })).toBeVisible();

  // The desk layout: the player beside the panel.
  await page.setViewportSize({ width: 1440, height: 900 });
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await snap(page, colorScheme === 'light' ? '26-creator-viewer-desk' : '26-creator-viewer-desk-dark');
  }
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

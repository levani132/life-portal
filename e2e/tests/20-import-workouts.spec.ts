import { account, expect, signIn, snap, test } from '../support';

/** Spec 060: a Liftoff export (made-up rows, the real file's shape) becomes history. */
const FILE = [
  'Date,Duration,Workout Name,Exercise Name,Set Order,Weight,Reps,Distance,Seconds,RPE,Notes',
  '2026-06-11 21:39:59,01 hours 00 minutes 00 seconds,,Bench Press,0,88.184904874,10,0,0,,',
  '2026-06-11 21:39:59,01 hours 00 minutes 00 seconds,,Bench Press,1,132.277357311,6,0,0,,',
  '2026-06-11 21:39:59,01 hours 00 minutes 00 seconds,,Zorbatron Hold,0,0,0,0,45,,',
  '2026-06-13 19:11:39,00 hours 45 minutes 00 seconds,,Lat Pulldown,0,110.2311310925,10,0,0,,',
].join('\n');

test('a Liftoff export is matched, checked and imported into the history', async ({ page }) => {
  const ana = await account('Ana');
  await signIn(page, ana);
  await page.goto('/settings/data');
  await page.getByRole('link', { name: /Import workouts from another app/ }).click();
  await page.locator('input[type=file]').setInputFiles({ name: 'liftoff_workout_data.csv', mimeType: 'text/csv', buffer: Buffer.from(FILE) });
  await expect(page.getByText(/2\s*workouts,\s*4\s*sets/)).toBeVisible();
  // Pounds were recognised: 88.18 lb reads as 40 kg.
  await expect(page.getByText('(the first weight reads as 40 kg)')).toBeVisible();
  // An unknown name is kept as the person's own, with its main muscle chosen.
  const hold = page.getByLabel('Zorbatron Hold becomes');
  await expect(hold).toHaveValue('new');
  await page.getByLabel('Zorbatron Hold: main muscle').selectOption('abdominals');
  await snap(page, '20-import-check');
  await page.getByRole('button', { name: 'Import 2 workouts' }).click();
  await expect(page.getByText(/Imported 2 workouts \(4 sets\)/)).toBeVisible();
  await snap(page, '20-import-done');
});

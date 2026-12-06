import { account, db, expect, signIn, snap, test } from '../support';

/**
 * Spec 055: progress photos. A separate consent first; Free has one slot; Plus chooses angles and
 * gets a slot for each. (The test server keeps no files, so no photo is stored here: the API side
 * is integration/progress-photos.integration.ts.)
 */
test('progress photos ask first, offer one slot, and one per chosen angle in Plus', async ({ page }) => {
  const ana = await account('Ana');
  await signIn(page, ana);
  await page.goto('/training/progress');
  await expect(page.getByRole('heading', { name: 'Progress photos' })).toBeVisible();
  // Free: one slot. The first tap asks whether body photos may be kept.
  await page.getByRole('button', { name: 'Add Progress photo' }).click();
  const consent = page.getByRole('dialog', { name: 'Keep progress photos?' });
  await expect(consent).toBeVisible();
  await snap(page, '14-progress-consent');
  await consent.getByRole('button', { name: 'Agree and continue' }).click();
  await expect(consent).toHaveCount(0);
  await expect(page.getByText(/With Plus, choose up to ten angles/)).toBeVisible();
  await snap(page, '14-progress-free');

  // Plus: choose angles; a slot for each.
  await (await db()).collection('entitlements').updateOne({ userId: ana.id }, { $set: { userId: ana.id, plus: { source: 'comp', active: true } } }, { upsert: true });
  await page.reload();
  // Front, side and back are there from the start; Angles adds more.
  for (const label of ['Front, relaxed', 'Side, relaxed', 'Back, relaxed']) await expect(page.getByRole('button', { name: `Add ${label}` })).toBeVisible();
  await page.getByRole('button', { name: 'Angles', exact: true }).click();
  const chooser = page.getByRole('dialog', { name: 'Your angles' });
  await expect(chooser.getByLabel(/Front, relaxed/)).toBeChecked();
  await chooser.getByLabel(/Front double biceps/).check();
  await chooser.getByRole('button', { name: 'Save' }).click();
  for (const label of ['Front, relaxed', 'Side, relaxed', 'Back, relaxed', 'Front double biceps']) {
    await expect(page.getByRole('button', { name: `Add ${label}` })).toBeVisible();
  }
  await snap(page, '14-progress-plus');
  // Plus: an angle's slot opens the camera with a guide (an outline, before the first photo).
  await page.getByRole('button', { name: 'Add Front double biceps' }).click();
  const camera = page.getByRole('dialog', { name: 'Camera: Front double biceps' });
  await expect(camera).toBeVisible();
  await expect(camera.getByRole('button', { name: 'Choose from your photos' })).toBeVisible();
  await snap(page, '14-progress-camera');
  await camera.getByRole('button', { name: 'Close the camera' }).click();
  await expect(camera).toHaveCount(0);
  await page.emulateMedia({ colorScheme: 'dark' });
  await snap(page, '14-progress-plus-dark');
  await page.emulateMedia({ colorScheme: 'light' });

  // Plus with no angles chosen: the one slot opens the guided camera too, never the phone's picker.
  await page.getByRole('button', { name: 'Angles', exact: true }).click();
  const angles = page.getByRole('dialog', { name: 'Your angles' });
  const ticked = angles.getByRole('checkbox', { checked: true });
  while ((await ticked.count()) > 0) await ticked.first().uncheck();
  await angles.getByRole('button', { name: 'Save' }).click();
  await page.getByRole('button', { name: 'Add Progress photo' }).click();
  const single = page.getByRole('dialog', { name: 'Camera: Progress photo' });
  await expect(single).toBeVisible();
  await single.getByRole('button', { name: 'Close the camera' }).click();
});

import { account, db, expect, signIn, snap, test } from '../support';

/** Spec 049: the team's board, opened by someone in the team group. */
test('the team board: columns, a task, moving it, and a bug reported from Menu', async ({ page }) => {
  const tester = await account('Tester');
  await (await db()).collection('users').updateOne({ email: tester.email }, { $set: { cohort: 'team' } });
  await signIn(page, tester);
  await page.goto('/menu');
  await page.getByRole('link', { name: 'Tasks' }).filter({ visible: true }).first().click();
  await expect(page.getByRole('region', { name: 'To test' }).filter({ visible: true }).first()).toBeVisible();
  await page.waitForTimeout(300);
  await snap(page, '07-board');

  // Open a seeded test and move it to Testing.
  await page.getByRole('button', { name: /Do a full workout/ }).filter({ visible: true }).first().click();
  const sheet = page.getByRole('dialog').filter({ hasText: 'Do a full workout' });
  await expect(sheet).toBeVisible();
  await sheet.getByLabel('Status').selectOption('testing');
  await expect(page.getByRole('region', { name: 'Testing' }).filter({ visible: true }).first().getByText('Do a full workout')).toBeVisible();
  await snap(page, '07-task');

  // A bug found on it, from the task.
  await sheet.getByRole('button', { name: 'Report a bug found on this' }).click();
  const report = page.getByRole('dialog', { name: /Bug found on LP-/ });
  await report.getByLabel('What went wrong').fill('Rest timer covers the last set');
  await report.getByRole('button', { name: 'Send' }).click();
  await expect(report.getByText(/Sent as LP-\d+/)).toBeVisible();
  await snap(page, '07-bug-sent');
});

test('someone outside the team sees no board', async ({ page }) => {
  const ana = await account('Ana');
  await signIn(page, ana);
  await page.goto('/menu');
  await expect(page.getByRole('link', { name: 'Tasks' })).toHaveCount(0);
  await page.goto('/settings/tasks');
  await expect(page.getByText('The board is for the team.').filter({ visible: true }).first()).toBeVisible();
});

import { account, call, db, expect, signIn, snap, test } from '../support';

/** Spec 049: the team's board, opened by someone in the team group. */
test('the team board: columns, a task, moving it, and a bug reported from Menu', async ({ page }) => {
  const tester = await account('Tester');
  await (await db()).collection('users').updateOne({ email: tester.email }, { $set: { cohort: 'team' } });
  await signIn(page, tester);
  await page.goto('/menu');
  await page.getByRole('link', { name: 'Tasks' }).filter({ visible: true }).first().click();
  await expect(page.getByRole('region', { name: 'To test' }).filter({ visible: true }).first()).toBeVisible();
  await expect(page.getByRole('region', { name: 'To be tested by AI' }).filter({ visible: true }).first()).toBeVisible();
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

/** Spec 049: a card is dragged to another column with a mouse (desktop) and with a finger (phone). */
async function teamMember(page: import('@playwright/test').Page) {
  const tester = await account('Dragger');
  await (await db()).collection('users').updateOne({ email: tester.email }, { $set: { cohort: 'team' } });
  return tester;
}

test('a card is dragged to another column with the mouse', async ({ page }) => {
  const tester = await teamMember(page);
  const title = `Mouse drag ${Date.now().toString(36)}`;
  await call(tester, 'POST', '/team/tasks', { title, status: 'todo' });
  await page.setViewportSize({ width: 1280, height: 900 });
  await signIn(page, tester);
  await page.goto('/settings/tasks');
  const card = page.locator('[data-card]').filter({ hasText: title }).filter({ visible: true }).first();
  const inProgress = page.locator('[data-column="inProgress"]').filter({ visible: true }).first();
  await expect(card).toBeVisible();
  const from = (await card.boundingBox())!;
  const to = (await inProgress.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + 20);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2 + 20, from.y + 30, { steps: 4 });
  await page.mouse.move(to.x + to.width / 2, to.y + 60, { steps: 12 });
  await expect(inProgress.locator('[data-drop-gap]')).toBeVisible();
  await snap(page, '07-drag-mouse');
  await page.mouse.up();
  await expect(inProgress.getByText(title)).toBeVisible();
  // No sheet opened by the click that ended the drag.
  await expect(page.getByRole('dialog').filter({ hasText: title })).toHaveCount(0);
  await expect.poll(async () => ((await call(tester, 'GET', '/team/board')) as unknown as { tasks: { title: string; status: string }[] }).tasks.find((task) => task.title === title)?.status).toBe('inProgress');
});

test('a card is dragged with a finger: hold, then move', async ({ page }) => {
  const tester = await teamMember(page);
  const title = `Touch drag ${Date.now().toString(36)}`;
  await call(tester, 'POST', '/team/tasks', { title, status: 'todo' });
  await signIn(page, tester);
  await page.goto('/settings/tasks');
  const card = page.locator('[data-card]').filter({ hasText: title }).filter({ visible: true }).first();
  await expect(card).toBeVisible();
  const box = (await card.boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: string, x: number, y: number) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] } as never);
  const x = box.x + box.width / 2;
  const y = box.y + 20;
  await touch('touchStart', x, y);
  await page.waitForTimeout(500);
  // Sideways towards the next column: the board scrolls near the right edge while held there.
  for (let step = 1; step <= 10; step += 1) await touch('touchMove', x + step * 15, y + step * 4);
  // Held near the right edge, the board scrolls by itself until In progress comes into view.
  const width = page.viewportSize()!.width;
  const target = page.locator('[data-column="inProgress"]').filter({ visible: true }).first();
  for (let step = 0; step < 80; step += 1) {
    const zone = (await target.boundingBox())!;
    if (zone.x < width * 0.5) break;
    await touch('touchMove', width - 20, y + 40);
    await page.waitForTimeout(20);
  }
  // Into the column, at its vertical middle (an empty column is short, so a fixed height below the
  // card can land under it) and clear of the 48 px bands at the screen's sides where the board
  // scrolls itself: a finger held there keeps sliding the column away. Measured again once still.
  const inside = async () => {
    const zone = (await target.boundingBox())!;
    const left = Math.max(zone.x + 16, 48 + 16);
    const right = Math.min(zone.x + zone.width - 16, width - 48 - 16);
    return { x: (left + right) / 2, y: zone.y + zone.height / 2 };
  };
  let point = await inside();
  await touch('touchMove', point.x, point.y - 6);
  await page.waitForTimeout(300);
  point = await inside();
  await touch('touchMove', point.x, point.y);
  await page.waitForTimeout(100);
  await expect(target.locator('[data-drop-gap]')).toBeVisible();
  await snap(page, '07-drag-touch');
  await touch('touchEnd', 0, 0);
  await expect.poll(async () => ((await call(tester, 'GET', '/team/board')) as unknown as { tasks: { title: string; status: string }[] }).tasks.find((task) => task.title === title)?.status).toBe('inProgress');
});

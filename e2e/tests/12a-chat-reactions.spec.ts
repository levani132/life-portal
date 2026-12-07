import { account, call, expect, signIn, snap, test } from '../support';

/**
 * LP-264: a long press opens a message's menu with reactions over a blurred chat; a reaction shows
 * under the message and reaches the other person; dragging the chat left shows the times.
 */
test('long press reacts to a message, and dragging left shows the times', async ({ page }) => {
  const ana = await account('Ana');
  const beka = await account('Beka');
  await call(ana, 'GET', '/social/me');
  await call(beka, 'GET', '/social/me');
  await call(ana, 'PUT', `/social/connections/${beka.id}`, { action: 'request' });
  await call(beka, 'PUT', `/social/connections/${ana.id}`, { action: 'accept' });
  const { id } = await call<{ id: string }>(ana, 'POST', '/messages/conversations', { userId: beka.id });
  await call(beka, 'POST', `/messages/conversations/${id}/messages`, { requestId: crypto.randomUUID(), text: 'Leg day done' });
  await call(ana, 'POST', `/messages/conversations/${id}/messages`, { requestId: crypto.randomUUID(), text: 'Nice, how heavy?' });

  await signIn(page, ana);
  await page.goto(`/messages/${id}`);
  const theirs = page.getByText('Leg day done', { exact: true });
  await expect(theirs).toBeVisible();
  // No options button any more: the menu opens on a long press.
  await expect(page.getByRole('button', { name: 'Message options' })).toHaveCount(0);
  const box = (await theirs.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(650);
  await page.mouse.up();
  const menu = page.getByRole('dialog', { name: 'Message options' });
  await expect(menu.getByRole('button', { name: 'Copy' })).toBeVisible();
  // LP-266: iOS's own Copy / Translate callout never comes up over the menu's copy of the message.
  expect(await menu.getByText('Leg day done', { exact: true }).evaluate((el) => {
    const style = getComputedStyle(el);
    return [style.userSelect || style.webkitUserSelect, document.getSelection()?.toString() ?? ''];
  })).toEqual(['none', '']);
  await expect(menu.getByRole('button', { name: 'Unsend' })).toHaveCount(0);
  await snap(page, '12a-message-menu');
  await page.emulateMedia({ colorScheme: 'dark' });
  await snap(page, '12a-message-menu-dark');
  await page.emulateMedia({ colorScheme: 'light' });
  await menu.getByRole('button', { name: 'React ❤️' }).click();
  await expect(menu).toBeHidden();
  await expect(page.getByRole('button', { name: /Reactions: ❤️ 1/ })).toBeVisible();
  await snap(page, '12a-message-reacted');

  // It reached the server, and Beka sees it.
  const page2 = await call<{ messages: { text?: string; reactions?: { emoji: string; userIds: string[] }[] }[] }>(beka, 'GET', `/messages/conversations/${id}/messages`);
  expect(page2.messages.find((m) => m.text === 'Leg day done')?.reactions).toEqual([{ emoji: '❤️', userIds: [ana.id] }]);

  // Your own message: Unsend is there.
  await page.getByText('Nice, how heavy?', { exact: true }).click({ button: 'right' });
  await expect(menu.getByRole('button', { name: 'Unsend' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(menu).toBeHidden();

  // Dragging the conversation left shows the times; letting go puts it back.
  const list = page.locator('[data-no-tab-swipe]').filter({ has: theirs }).first();
  await list.evaluate((el) => {
    const point = (x: number) => new Touch({ identifier: 1, target: el, clientX: x, clientY: 300 });
    el.dispatchEvent(new TouchEvent('touchstart', { touches: [point(300)], bubbles: true, cancelable: true }));
    for (const x of [290, 270, 240, 210]) el.dispatchEvent(new TouchEvent('touchmove', { touches: [point(x)], bubbles: true, cancelable: true }));
  });
  expect(await list.evaluate((el) => (el as HTMLElement).dataset.revealing)).toBe('drag');
  await snap(page, '12a-chat-times');
  await list.evaluate((el) => el.dispatchEvent(new TouchEvent('touchend', { touches: [], bubbles: true })));
  await page.waitForTimeout(400);
  // At rest nothing is transformed.
  expect(await list.evaluate((el) => (el as HTMLElement).dataset.revealing ?? null)).toBeNull();
});

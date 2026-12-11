import { account, call, expect, signIn, snap, test } from '../support';

/**
 * LP-107: a long chat opens at its newest message, loads older ones on its own when scrolled up
 * (keeping the reader where they were), and never pulls in every page at once.
 */
test('a long chat opens at the newest message and loads older ones while scrolling up', async ({ page }) => {
  const ana = await account('Ana');
  const beka = await account('Beka');
  await call(ana, 'GET', '/social/me');
  await call(beka, 'GET', '/social/me');
  await call(ana, 'PUT', `/social/connections/${beka.id}`, { action: 'request' });
  await call(beka, 'PUT', `/social/connections/${ana.id}`, { action: 'accept' });
  const { id: conversation } = await call<{ id: string }>(ana, 'POST', '/messages/conversations', { userId: beka.id });
  for (let index = 1; index <= 45; index += 1) {
    await call(index % 2 ? ana : beka, 'POST', `/messages/conversations/${conversation}/messages`, { requestId: crypto.randomUUID(), text: `Message number ${index}` });
  }

  await signIn(page, ana);
  await page.goto(`/messages/${conversation}`);
  await expect(page.getByText('Message number 45', { exact: true })).toBeInViewport();
  // Only the newest page: nothing older was fetched just by opening.
  await page.waitForTimeout(1000);
  await expect(page.getByText('Message number 15', { exact: true })).toHaveCount(0);
  await snap(page, '11-chat-newest');
  // Nothing scrolls the page itself: the header can never move.
  expect(await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight)).toBeLessThanOrEqual(0);

  // A tap on the message box focuses it without scrolling anything (LP-112).
  await page.getByRole('textbox', { name: 'Message' }).tap();
  await expect(page.getByRole('textbox', { name: 'Message' })).toBeFocused();
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await page.getByRole('textbox', { name: 'Message' }).blur();

  // The keyboard makes the visible area shorter: the header stays at the top and the newest
  // message stays just above the composer (the browser here resizes; iOS shrinks the viewport).
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: size.width, height: size.height - 340 });
  await expect(page.getByText('Message number 45', { exact: true })).toBeInViewport();
  expect(await page.getByRole('link', { name: 'Back to messages' }).evaluate((el) => el.getBoundingClientRect().top)).toBeLessThan(80);
  await snap(page, '11-chat-keyboard');
  await page.setViewportSize(size);
  await expect(page.getByText('Message number 45', { exact: true })).toBeInViewport();

  // LP-328: the composer growing a line (and shrinking back) keeps the newest message the same
  // distance above it: the list's anchor is its bottom, and nothing covers the last line.
  const box = page.getByRole('textbox', { name: 'Message' });
  const newest = page.getByText('Message number 45', { exact: true });
  const gap = async () => (await box.evaluate((el) => el.getBoundingClientRect().top)) - (await newest.evaluate((el) => el.getBoundingClientRect().bottom));
  const before = await gap();
  await box.focus();
  await box.pressSequentially('one');
  for (const line of ['two', 'three']) {
    await page.keyboard.press('Shift+Enter');
    await box.pressSequentially(line);
  }
  await expect.poll(() => box.evaluate((el) => el.getBoundingClientRect().height)).toBeGreaterThan(60);
  await expect.poll(gap).toBeCloseTo(before, 0);
  await box.fill('');
  await expect.poll(gap).toBeCloseTo(before, 0);
  await box.blur();

  // Scrolling up brings the older page in, and what was on screen stays on screen.
  // The chat is a fixed box (LP-110): its message list is what scrolls.
  await page.locator('[data-kb-frame] .overflow-y-auto').first().evaluate((list) => list.scrollTo({ top: 0 }));
  const anchor = page.getByText('Message number 16', { exact: true });
  await expect(page.getByText('Message number 1', { exact: true })).toHaveCount(1);
  await expect(anchor).toBeInViewport();
  await expect(page.getByText('Loading earlier messages…')).toHaveCount(0);
});

import { randomUUID } from 'node:crypto';
import { account, call, expect, signIn, snap, test } from '../support';

/**
 * LP-265: the app in a desktop browser (1024 px and wider): the rail instead of the tab bar, and
 * each main screen laid out for the width, with and without a wallpaper. Screenshots for review.
 */
test.use({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 1,
  isMobile: false,
  hasTouch: false,
  userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
});

const SCREENS = [
  ['home', '/'],
  ['profile', '/profile'],
  ['post', 'POST'],
  ['food', '/nutrition'],
  ['training', '/training'],
  ['settings', '/settings'],
  ['activity', '/activity'],
  ['friends', '/friends'],
  ['friend-portal', 'FRIEND'],
  ['search', '/search'],
  ['messages', '/messages'],
] as const;

test('the main screens on a desktop, with and without a wallpaper', async ({ page }) => {
  test.setTimeout(180_000);
  const ana = await account('Ana');
  const beka = await account('Beka');
  await call(ana, 'GET', '/social/me');
  await call(beka, 'GET', '/social/me');
  await call(ana, 'PUT', `/social/connections/${beka.id}`, { action: 'request' });
  await call(beka, 'PUT', `/social/connections/${ana.id}`, { action: 'accept' });
  const post = await call<{ id: string }>(ana, 'POST', '/posts', { requestId: randomUUID(), title: '', caption: 'Morning run along the river, then oats.', audience: 'public' });
  await call(beka, 'POST', `/posts/${post.id}/comments`, { text: 'Looks great', requestId: randomUUID() });
  await call(beka, 'POST', '/posts', { requestId: randomUUID(), title: '', caption: 'Leg day done. Squats felt light today.', audience: 'friends' });
  // A friend's portal with widgets, to see their sizes on a wide screen.
  await call(beka, 'PUT', '/portal', { moduleVisibility: { nutrition: 'friends', training: 'friends', stocks: 'friends', money: 'friends', projects: 'friends' } });
  await signIn(page, ana);

  // Owner, 2026-12-07: the profile first, with who you use the app as; Menu turns the rail into
  // Menu's list, with a way back.
  await page.goto('/');
  const rail = page.getByRole('navigation', { name: 'Main navigation' }).filter({ visible: true });
  await expect(rail.getByRole('link', { name: 'Ana' })).toBeVisible();
  await rail.getByRole('button', { name: 'Use the app as' }).click();
  await expect(page.getByRole('dialog', { name: 'Use the app as' })).toBeVisible();
  await snap(page, '21-desk-identity');
  await page.keyboard.press('Escape');
  // Menu has no page on a desktop: the rail becomes the menu, the modules last.
  await rail.getByRole('button', { name: 'Menu' }).click();
  await expect(page).toHaveURL(/\/$/);
  await expect(rail.getByRole('link', { name: 'Settings' })).toBeVisible();
  await expect(rail.getByRole('link', { name: 'Training' })).toBeVisible();
  await expect(rail.getByRole('link', { name: 'Home', exact: true })).toHaveCount(0);
  await snap(page, '21-desk-rail-menu');
  await rail.getByRole('link', { name: 'Privacy and sharing' }).click();
  await expect(page).toHaveURL(/\/settings\/privacy$/);
  await expect(rail.getByRole('link', { name: 'Privacy and sharing' })).toHaveAttribute('aria-current', 'page');
  await rail.getByRole('button', { name: 'Back' }).click();
  await expect(rail.getByRole('link', { name: 'Home', exact: true })).toBeVisible();
  // A link to /menu (an old bookmark) opens the rail's menu over Home instead of a page.
  await page.goto('/menu');
  await expect(page).toHaveURL(/\/$/);
  await expect(rail.getByRole('link', { name: 'Privacy and sharing' })).toBeVisible();
  await rail.getByRole('button', { name: 'Back' }).click();

  // A chat's options: the screen dims and blurs, only the name stays sharp, the list hangs from it.
  const { id: chat } = await call<{ id: string }>(ana, 'POST', '/messages/conversations', { userId: beka.id });
  await page.goto(`/messages/${chat}`);
  await page.getByRole('button', { name: 'Beka: chat options' }).click();
  await expect(page.getByRole('dialog', { name: 'Chat options' })).toBeVisible();
  await snap(page, '21-desk-chat-options');
  await page.keyboard.press('Escape');

  for (const wallpaper of [false, true]) {
    if (wallpaper) await call(ana, 'PUT', '/social/me/wallpaper', { preset: 'dusk' });
    for (const [name, path] of SCREENS) {
      await page.goto(path === 'POST' ? `/posts/${post.id}` : path === 'FRIEND' ? `/people/${beka.id}` : path);
      await page.waitForLoadState('networkidle').catch(() => undefined);
      await page.waitForTimeout(600);
      // The phone's tab bar is never shown on a desktop; the rail is.
      await expect(page.getByRole('navigation', { name: 'Main navigation' }).filter({ visible: true })).toHaveCount(1);
      // Variant B (owner, 2026-12-07): on a desktop the wallpaper is in the rail only; pages stay plain.
      if (wallpaper) {
        await expect(rail.locator('img')).toHaveCount(1);
        await expect(page.locator('html')).not.toHaveAttribute('data-wallpaper', /.*/);
      }
      // The chats column scrolls up and down only (the friends row scrolls sideways inside it).
      if (name === 'messages') {
        const column = page.locator('.desk-glass').filter({ visible: true }).first();
        expect(await column.evaluate((el) => getComputedStyle(el).overflowX)).toBe('hidden');
        // Nor does the friends row show a scrollbar, hovered or not (the wheel moves it sideways).
        const friends = page.getByRole('list', { name: 'Friends' }).filter({ visible: true }).first();
        await friends.hover();
        expect(await friends.evaluate((el) => getComputedStyle(el).scrollbarWidth)).toBe('none');
      }
      const shot = `21-desk-${name}${wallpaper ? '-wallpaper' : ''}`;
      await snap(page, shot);
      if (name === 'home' || name === 'profile' || name === 'friend-portal') {
        await page.emulateMedia({ colorScheme: 'dark' });
        await snap(page, `${shot}-dark`);
        await page.emulateMedia({ colorScheme: 'light' });
      }
    }
  }

  // A smaller desktop window (1024 to 1279 px): the rail keeps its names, the chats a narrower column.
  await page.setViewportSize({ width: 1100, height: 800 });
  for (const [name, path] of [['home', '/'], ['messages', '/messages']] as const) {
    await page.goto(path);
    await page.waitForTimeout(800);
    await expect(rail.getByRole('link', { name: 'Home', exact: true })).toBeVisible();
    await snap(page, `21-desk-small-${name}`);
  }

  // Owner, 2026-12-07: a photo dragged in from the computer is added to the new post.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto('/new');
  await expect(page.getByRole('dialog', { name: 'New post' })).toBeVisible();
  const files = await page.evaluateHandle(async () => {
    const blob = await (await fetch('/meal-tests/banana-oatmeal.jpg')).blob();
    const transfer = new DataTransfer();
    transfer.items.add(new File([blob], 'breakfast.jpg', { type: 'image/jpeg' }));
    return transfer;
  });
  await page.evaluate((dataTransfer) => window.dispatchEvent(new DragEvent('dragenter', { dataTransfer, bubbles: true, cancelable: true })), files);
  await expect(page.getByText('Drop to add photos and videos')).toBeVisible();
  await snap(page, '21-desk-drop');
  await page.evaluate((dataTransfer) => window.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true })), files);
  await expect(page.getByText('Drop to add photos and videos')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Remove photo 1' })).toBeVisible();

  // …and into a chat, where it waits to be sent with the next message.
  await page.goto(`/messages/${chat}`);
  await expect(page.getByRole('textbox', { name: 'Message' })).toBeVisible();
  // A dragged file belongs to the page it was made on: made again after the navigation.
  const chatFiles = await page.evaluateHandle(async () => {
    const blob = await (await fetch('/meal-tests/banana-oatmeal.jpg')).blob();
    const transfer = new DataTransfer();
    transfer.items.add(new File([blob], 'breakfast.jpg', { type: 'image/jpeg' }));
    return transfer;
  });
  await page.evaluate((dataTransfer) => window.dispatchEvent(new DragEvent('dragenter', { dataTransfer, bubbles: true, cancelable: true })), chatFiles);
  await expect(page.getByText('Drop to send photos and videos')).toBeVisible();
  await page.evaluate((dataTransfer) => window.dispatchEvent(new DragEvent('drop', { dataTransfer, bubbles: true, cancelable: true })), chatFiles);
  await expect(page.getByRole('img', { name: 'Photo to send' })).toBeVisible();
});

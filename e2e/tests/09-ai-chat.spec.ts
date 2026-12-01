import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import type { AiChatMessage } from '@life-portal/shared-types';
import { account, call, expect, signIn, snap, test, today } from '../support';

/**
 * LP-54: the AI coach is pinned in Messages. The first message asks for consent; the answer can
 * carry a card that logs only when tapped. The test server has no AI keys, so the chat routes are
 * stubbed; the Log tap writes to the real diary (the API side is covered by ai-chat.integration).
 */
test('the AI coach asks first, answers, and logs a proposed food only on a tap', async ({ page }) => {
  const ana = await account('Ana');
  const food = await call<{ id: string; name: string }>(ana, 'POST', '/nutrition/foods', { name: `Coach oats ${randomUUID().slice(0, 6)}`, unit: 'g', servingSize: 40, entryMode: 'per_100', energyKcal: 380, proteinMg: 13000, fatMg: 7000, carbMg: 60000 });
  const day = today();
  const reply: AiChatMessage = {
    id: '6b0000000000000000000001',
    role: 'assistant',
    text: 'Here is your breakfast. Tap Log if it looks right.',
    cards: [{ id: 'card-1', kind: 'log', day, slot: 'breakfast', status: 'proposed', items: [{ ref: { kind: 'own', foodId: food.id }, name: food.name, amount: 60, unit: 'g', energyKcal: 228, proteinMg: 7800 }] }],
    createdAt: new Date().toISOString(),
  };
  // The test server has no AI keys, so the view is stubbed too; consent is remembered here.
  let consented = false;
  await page.route('**/api/ai/chat?*', async (route) => {
    await route.fulfill({ json: { enabled: true, provider: 'anthropic', consented, messages: [], hasMore: false, memories: [] } });
  });
  await page.route('**/api/ai/chat/consent', async (route) => {
    expect(route.request().postDataJSON()).toEqual({ provider: 'anthropic' });
    consented = true;
    await route.fulfill({ status: 204 });
  });
  await page.route('**/api/ai/chat/messages?*', async (route) => {
    const body = route.request().postDataJSON();
    if (body.photo) {
      // LP-83: a photo goes as a re-drawn JPEG with a small copy, even with no text.
      expect(body).toMatchObject({ text: '', photo: expect.any(String), thumb: expect.any(String) });
      await route.fulfill({ json: { messages: [
        { id: '6b0000000000000000000002', role: 'user', text: 'What do you think of this photo?', photo: { thumbUrl: '/meal-tests/banana-oatmeal.jpg', photoUrl: '/meal-tests/banana-oatmeal.jpg' }, createdAt: new Date().toISOString() },
        { id: '6b0000000000000000000003', role: 'assistant', text: 'Oatmeal with berries, about 300 g.', createdAt: new Date().toISOString() },
      ] } });
      return;
    }
    expect(body).toEqual({ text: 'I had 60 g of oats for breakfast' });
    await route.fulfill({ json: { messages: [{ id: '6b0000000000000000000000', role: 'user', text: 'I had 60 g of oats for breakfast', createdAt: new Date().toISOString() }, reply] } });
  });
  // The tap logs through the diary's own write; the card's state comes back from the server.
  await page.route('**/api/ai/chat/messages/*/cards/card-1/log', async (route) => {
    await call(ana, 'POST', '/nutrition/entries', { day, slot: 'breakfast', foodId: food.id, amount: 60 });
    await route.fulfill({ json: { ...reply, cards: [{ ...reply.cards![0], status: 'logged' }] } });
  });

  await signIn(page, ana);
  await page.goto('/messages');
  await page.getByRole('link', { name: /AI coach/ }).click();
  await expect(page.getByText(/Each message you send goes to/)).toBeVisible();
  await snap(page, '09-ai-consent');
  await page.getByRole('button', { name: 'Agree and start' }).click();

  const box = page.getByRole('textbox', { name: 'Message' });
  await box.fill('I had 60 g of oats for breakfast');
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText('Here is your breakfast.')).toBeVisible();
  await expect(page.getByText('228 kcal').first()).toBeVisible();
  await snap(page, '09-ai-card');
  await page.emulateMedia({ colorScheme: 'dark' });
  await snap(page, '09-ai-card-dark');
  await page.emulateMedia({ colorScheme: 'light' });

  await page.getByRole('button', { name: 'Log', exact: true }).click();
  await expect(page.getByText('Logged', { exact: true })).toBeVisible();
  const entries = await call<{ facts: { name: string }; amount: number }[]>(ana, 'GET', `/nutrition/entries?day=${day}`);
  expect(entries).toEqual([expect.objectContaining({ amount: 60, facts: expect.objectContaining({ name: food.name }) })]);

  // LP-83: a photo with no words; it shows in the bubble.
  await page.getByRole('button', { name: 'Add a photo' }).click();
  await page.locator('input[type="file"][accept="image/*"]').last().setInputFiles(join(__dirname, '../../apps/web/public/meal-tests/banana-oatmeal.jpg'));
  await expect(page.getByRole('img', { name: 'Photo to send' })).toBeVisible();
  await page.getByRole('button', { name: 'Send' }).click();
  await expect(page.getByText('Oatmeal with berries, about 300 g.')).toBeVisible();
  await expect(page.getByRole('img', { name: 'Your photo' })).toBeVisible();
  await snap(page, '09-ai-photo');

  // LP-81: the scans are a tap away; a scan opens to what the AI saw, and "Ask about this" drafts a
  // message naming it. (The list is stubbed: the test server keeps no photos.)
  await page.route('**/api/nutrition/meal-scans*', async (route) => {
    await route.fulfill({
      json: {
        hasMore: false,
        scans: [{ id: '6b0000000000000000000009', day, createdAt: new Date().toISOString(), status: 'open', photoUntil: '2027-03-01', items: [
          { name: 'Khinkali', amount: 720, unit: 'g', kind: 'own', matchName: 'Khinkali', energyKcal: 1260, proteinMg: 57600, logged: true },
          { name: 'Adjika', amount: 30, unit: 'g', kind: 'estimate', energyKcal: 24, proteinMg: 300 },
        ] }],
      },
    });
  });
  await page.getByRole('button', { name: 'Your scans' }).click();
  await page.getByRole('button', { name: /Scan from .*: Khinkali, Adjika/ }).click();
  await expect(page.getByText('· not logged')).toBeVisible();
  await snap(page, '09-ai-scan');
  await page.getByRole('button', { name: 'Ask about this' }).click();
  await expect(page.getByRole('textbox', { name: 'Message' })).toHaveValue(/\[scan 6b0000000000000000000009\]: $/);

  // What it remembers is one tap away, and empty until it saves something.
  await page.getByRole('button', { name: 'What the AI remembers' }).click();
  await expect(page.getByText(/Nothing yet/)).toBeVisible();
});

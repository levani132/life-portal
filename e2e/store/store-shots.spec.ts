import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import type { Page } from '@playwright/test';
import { account, call, db, expect, signIn, test, today, type Account } from '../support';

/**
 * LP-74: the raw phone screens for the store listings, from one demo account with realistic data
 * (no "E2E" names, no money modules, no developer tools). `compose.mjs` frames them.
 */
const RAW = join(__dirname, 'raw');
const shot = async (page: Page, name: string) => {
  await page.waitForTimeout(700);
  await page.screenshot({ path: join(RAW, `${name}.png`) });
};
const daysAgo = (n: number) => {
  const date = new Date(`${today()}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() - n);
  return date.toISOString().slice(0, 10);
};

const FOODS = {
  yogurt: { name: 'Greek yogurt', energyKcal: 97, protein: 9, carb: 4, fat: 5 },
  granola: { name: 'Granola', energyKcal: 471, protein: 10, carb: 64, fat: 20 },
  blueberries: { name: 'Blueberries', energyKcal: 57, protein: 0.7, carb: 14, fat: 0.3 },
  chicken: { name: 'Chicken breast, grilled', energyKcal: 165, protein: 31, carb: 0, fat: 3.6 },
  rice: { name: 'Basmati rice, cooked', energyKcal: 121, protein: 3.5, carb: 25, fat: 0.4 },
  broccoli: { name: 'Broccoli', energyKcal: 35, protein: 2.4, carb: 7, fat: 0.4 },
  almonds: { name: 'Almonds', energyKcal: 579, protein: 21, carb: 22, fat: 50 },
  banana: { name: 'Banana', energyKcal: 89, protein: 1.1, carb: 23, fat: 0.3 },
};

async function makeFood(who: Account, food: (typeof FOODS)[keyof typeof FOODS]) {
  return call<{ id: string }>(who, 'POST', '/nutrition/foods', {
    name: food.name,
    unit: 'g',
    servingSize: 100,
    entryMode: 'per_100',
    energyKcal: food.energyKcal,
    proteinMg: Math.round(food.protein * 1000),
    carbMg: Math.round(food.carb * 1000),
    fatMg: Math.round(food.fat * 1000),
  });
}

test('store screenshots', async ({ page }) => {
  const emma = await account('Emma');
  const lucas = await account('Lucas');
  // The test database switches features on per group; the money modules stay unselected below,
  // so nothing a person who installs the app cannot use is shown.
  await (await db()).collection('users').updateOne({ email: emma.email }, { $set: { name: 'Emma' } });
  for (const who of [emma, lucas]) await call(who, 'GET', '/social/me');
  await call(emma, 'PUT', '/social/me', { username: 'emma', displayName: 'Emma Clarke', bio: 'Lifting, cooking, slowly getting stronger.', discoverable: true });
  await call(lucas, 'PUT', '/social/me', { username: 'lucas', displayName: 'Lucas Martin', bio: 'Runner. Coffee first.', discoverable: true });
  await call(emma, 'PUT', `/social/connections/${lucas.id}`, { action: 'request' });
  await call(lucas, 'PUT', `/social/connections/${emma.id}`, { action: 'accept' });
  await call(emma, 'PUT', '/portal', { selectedModules: ['nutrition', 'training'], moduleVisibility: { nutrition: 'friends', training: 'friends' } });
  await call(emma, 'PUT', '/social/me/wallpaper', { preset: 'alpine' });
  await call(emma, 'PUT', '/training/profile', { shareWorkouts: true, shareRecords: true, shareLevel: true });
  await call(emma, 'PUT', '/portal/arrangement', { order: ['training', 'nutrition'], sizes: { training: '4x2', nutrition: '4x2' } });

  // Food: a profile with targets, a normal day so far, and weigh-ins over two weeks.
  await call(emma, 'PUT', '/nutrition/profile', { sex: 'female', heightCm: 168, birthDate: '1996-04-12', goal: 'maintain', shareMeals: true });
  const foods: Record<string, { id: string }> = {};
  for (const [key, food] of Object.entries(FOODS)) foods[key] = await makeFood(emma, food);
  // Home asks the server for today, the Food screen uses the phone's day; between midnight UTC and
  // the day's start they differ, so the demo day is logged on both.
  const days = [...new Set([today(), new Date().toISOString().slice(0, 10)])];
  const log = async (slot: string, key: string, amount: number) => {
    for (const day of days) await call(emma, 'POST', '/nutrition/entries', { day, slot, foodId: foods[key].id, amount });
  };
  await log('breakfast', 'yogurt', 200);
  await log('breakfast', 'granola', 45);
  await log('breakfast', 'blueberries', 80);
  await log('lunch', 'chicken', 160);
  await log('lunch', 'rice', 180);
  await log('lunch', 'broccoli', 120);
  await log('snack', 'almonds', 25);
  await log('snack', 'banana', 120);
  for (let n = 13, grams = 64_900; n >= 0; n -= 2, grams -= 150) {
    await call(emma, 'PUT', `/nutrition/weigh-ins?today=${today()}`, { day: daysAgo(n), weightGrams: grams });
  }

  // Training: four lifts, three workouts a week for two weeks, a little heavier each time.
  const lift = async (name: string, muscle: string) =>
    call<{ id: string }>(emma, 'POST', '/training/exercises', { name, primaryMuscles: [muscle], equipmentType: 'barbell', measure: 'weight_reps' });
  const squat = await lift('Back squat', 'quadriceps');
  const bench = await lift('Bench press', 'chest');
  const row = await lift('Barbell row', 'lats');
  const deadlift = await lift('Deadlift', 'hamstrings');
  const workout = async (day: string, list: [{ id: string }, number][], finish: boolean) => {
    // A real hour at the gym in the evening (live: started an hour ago), so durations are not 0.
    const started = finish ? new Date(`${day}T15:00:00Z`) : new Date(Date.now() - 50 * 60_000);
    const session = await call<{ id: string }>(emma, 'POST', '/training/sessions', { requestId: randomUUID(), day, startedAt: started.toISOString() });
    let minute = 4;
    for (const [exercise, kg] of list) {
      const added = await call<{ id: string }>(emma, 'POST', `/training/sessions/${session.id}/exercises`, { requestId: randomUUID(), exerciseId: exercise.id });
      for (let set = 0; set < 3; set++, minute += 5) {
        // Each set at its own time in the workout: a workout cannot end before its last set.
        const loggedAt = new Date(Math.min(started.getTime() + minute * 60_000, Date.now())).toISOString();
        await call(emma, 'POST', `/training/sessions/${session.id}/exercises/${added.id}/sets`, { requestId: randomUUID(), reps: set === 2 ? 6 : 8, weightGrams: kg * 1000, loggedAt });
      }
    }
    if (finish) await call(emma, 'POST', `/training/sessions/${session.id}/finish`, { endedAt: new Date(started.getTime() + 58 * 60_000).toISOString() });
    return session;
  };
  const plan: [number, [{ id: string }, number][]][] = [
    [13, [[squat, 60], [bench, 37.5], [row, 40]]],
    [11, [[deadlift, 80], [bench, 37.5], [row, 42.5]]],
    [9, [[squat, 62.5], [bench, 40], [row, 42.5]]],
    [7, [[deadlift, 85], [bench, 40], [row, 45]]],
    [5, [[squat, 65], [bench, 42.5], [row, 45]]],
    [3, [[deadlift, 87.5], [bench, 42.5], [row, 47.5]]],
    [1, [[deadlift, 90], [bench, 42.5], [row, 47.5]]],
  ];
  for (const [n, list] of plan) await workout(daysAgo(n), list, true);

  // Social: a post with a comment and likes, and a short conversation.
  const post = await call<{ id: string }>(emma, 'POST', '/posts', { requestId: randomUUID(), title: 'New deadlift best', caption: '90 kg for 8 today. Two weeks ago 80 felt heavy. Slow and steady.', audience: 'friends' });
  await call(lucas, 'PUT', `/posts/${post.id}/like`);
  await call(lucas, 'POST', `/posts/${post.id}/comments`, { requestId: randomUUID(), text: 'That is huge, well done! 💪' });
  await call(lucas, 'POST', '/posts', { requestId: randomUUID(), title: 'Sunday long run', caption: '18 km along the river, the first cold morning of the year.', audience: 'friends' });
  const chat = await call<{ id: string }>(emma, 'POST', '/messages/conversations', { userId: lucas.id });
  await call(lucas, 'POST', `/messages/conversations/${chat.id}/messages`, { requestId: randomUUID(), text: 'Training tomorrow at 8?' });
  await call(emma, 'POST', `/messages/conversations/${chat.id}/messages`, { requestId: randomUUID(), text: 'Yes! Legs day, bring coffee ☕' });

  await signIn(page, emma);

  // 1. Home, on the friends' feed.
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('data-wallpaper', 'band');
  const following = page.getByRole('tab', { name: 'Following' }).or(page.getByRole('button', { name: 'Following' })).first();
  if (await following.isVisible().catch(() => false)) await following.click();
  await page.waitForTimeout(1500);
  await shot(page, '1-home');

  // 2. Food day.
  await page.goto('/nutrition');
  await expect(page.getByRole('heading', { name: 'Breakfast' })).toBeVisible();
  await shot(page, '2-food');

  // 3. The portal.
  await page.goto('/profile');
  await expect(page.locator('html')).toHaveAttribute('data-wallpaper', 'on');
  await page.waitForTimeout(1500);
  await shot(page, '3-portal');

  // 4. The post, with its comment open.
  await page.goto(`/posts/${post.id}`);
  await expect(page.locator('text=Two weeks ago >> visible=true').first()).toBeVisible();
  const comments = page.getByRole('button', { name: /comment/i }).filter({ visible: true }).first();
  if (await comments.isVisible().catch(() => false)) await comments.click();
  await page.waitForTimeout(800);
  await shot(page, '4-post');

  // 5. Messages.
  await page.goto('/messages');
  await expect(page.getByText('Lucas').first()).toBeVisible();
  await shot(page, '5-messages');

  // 6. A workout in progress.
  const live = await workout(today(), [[squat, 67.5], [bench, 45], [row, 47.5]], false);
  await page.goto('/training');
  await expect(page.getByText('Back squat').first()).toBeVisible();
  await shot(page, '6-workout');

  // 7. Training after it: the week, records and level.
  await call(emma, 'POST', `/training/sessions/${live.id}/finish`, {});
  await page.goto('/training');
  await page.waitForTimeout(1500);
  await shot(page, '7-training');
});

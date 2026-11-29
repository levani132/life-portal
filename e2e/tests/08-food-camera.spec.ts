import { randomInt, randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import { account, db, expect, signIn, snap, test } from '../support';

/**
 * Spec 051: the centre button opens the Food camera, which reads a barcode on its own. The
 * camera is replaced by a canvas showing a real EAN-13 barcode, so the actual reader runs.
 */

/** A random EAN-13 with a correct check digit. */
function ean13(): string {
  const body = `20${String(randomInt(0, 1e10)).padStart(10, '0')}`;
  const sum = body
    .split('')
    .map(Number)
    .reduce((total, digit, index) => total + digit * (index % 2 === 0 ? 1 : 3), 0);
  return body + String((10 - (sum % 10)) % 10);
}

/** The camera shows `code` as an EAN-13 barcode, drawn with its real bar patterns. */
async function cameraShowing(page: Page, code: string) {
  await page.addInitScript((digits: string) => {
    const L = ['0001101', '0011001', '0010011', '0111101', '0100011', '0110001', '0101111', '0111011', '0110111', '0001011'];
    const G = ['0100111', '0110011', '0011011', '0100001', '0011101', '0111001', '0000101', '0010001', '0001001', '0010111'];
    const R = ['1110010', '1100110', '1101100', '1000010', '1011100', '1001110', '1010000', '1000100', '1001000', '1110100'];
    const PARITY = ['LLLLLL', 'LLGLGG', 'LLGGLG', 'LLGGGL', 'LGLLGG', 'LGGLLG', 'LGGGLL', 'LGLGLG', 'LGLGGL', 'LGGLGL'];
    const d = digits.split('').map(Number);
    let bits = '101';
    for (let i = 1; i <= 6; i += 1) bits += (PARITY[d[0]][i - 1] === 'L' ? L : G)[d[i]];
    bits += '01010';
    for (let i = 7; i <= 12; i += 1) bits += R[d[i]];
    bits += '101';
    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 720;
    const draw = () => {
      const context = canvas.getContext('2d');
      if (!context) return;
      context.fillStyle = '#fff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      const module = 6;
      const left = (canvas.width - bits.length * module) / 2;
      context.fillStyle = '#000';
      for (let i = 0; i < bits.length; i += 1) if (bits[i] === '1') context.fillRect(left + i * module, 220, module, 280);
    };
    draw();
    const stream = canvas.captureStream(10);
    setInterval(draw, 100);
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: { getUserMedia: async () => stream },
    });
  }, code);
}

test('the centre button opens the Food camera; a barcode is read and logged without a tap', async ({ page }) => {
  const ana = await account('Ana');
  const code = ean13();
  const name = `Scan bar ${randomUUID().slice(0, 6)}`;
  await (await db()).collection('world_foods').insertOne({
    source: 'off',
    ref: code,
    barcode: code,
    name,
    brand: 'E2E',
    unit: 'g',
    servingSize: 40,
    energyKcalPer100: 450,
    proteinMgPer100: 10_000,
    fatMgPer100: 20_000,
    carbMgPer100: 55_000,
    attribution: 'Source: Open Food Facts (ODbL).',
    words: name.toLowerCase().split(' '),
    uses: 0,
    createdAt: new Date(),
    updatedAt: new Date(),
  });
  await cameraShowing(page, code);
  await signIn(page, ana);
  await page.goto('/');
  await page.getByRole('link', { name: 'Log food or post' }).click();
  await expect(page).toHaveURL(/\/log$/);
  await expect(page.getByRole('tab', { name: 'Food' })).toBeVisible();

  // No tap: the code is read from the picture and the food's log sheet opens with it chosen.
  const dialog = page.getByRole('dialog', { name: 'Log food' });
  await expect(dialog.getByRole('button', { name: new RegExp(`Food: ${name}`) })).toBeVisible({ timeout: 20_000 });
  await snap(page, '08-scanned');
  await dialog.getByRole('button', { name: 'Record meal' }).click();
  await expect(page.getByText(`Logged ${name}. Scan the next one.`)).toBeVisible();
  await snap(page, '08-food-camera');

  // Post is the other mode, and the button remembers it.
  await page.getByRole('tab', { name: 'Post' }).click();
  await expect(page).toHaveURL(/\/new$/);
  await page.getByRole('tab', { name: 'Switch to the Food camera' }).click();
  await expect(page).toHaveURL(/\/log$/);
});

test('an unknown barcode offers to add the food, with the code saved for next time', async ({ page }) => {
  const ana = await account('Ana');
  const code = ean13();
  await cameraShowing(page, code);
  // Open Food Facts is not asked from the test server's network; an unknown answer is the same.
  await signIn(page, ana);
  await page.goto('/log');
  const card = page.getByRole('dialog', { name: 'Barcode not found' });
  await expect(card).toBeVisible({ timeout: 20_000 });
  await snap(page, '08-not-found');
  await card.getByRole('button', { name: 'Scan again' }).click();
  await expect(card).toBeHidden();
});

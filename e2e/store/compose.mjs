/**
 * LP-74: frames the raw phone screens (`raw/`, from store-shots.spec.ts) as store images: the
 * headline on the app's own dark colour and the screen below it in a rounded phone frame, running
 * off the bottom edge. Google Play phone size, 1080 × 1920 (9:16).
 *
 *   npm i --no-save sharp && node e2e/store/compose.mjs
 *
 * Writes apps/mobile/assets/store/play-screens/. Edit SHOTS to change the order or the words.
 */
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, '../../apps/mobile/assets/store/play-screens');
mkdirSync(out, { recursive: true });

const SHOTS = [
  ['2-food', 'Log a meal\nin seconds', 'Search, scan a barcode or snap a photo'],
  ['1-home', 'Your day,\nin one place', 'Food, training and friends together'],
  ['6-workout', 'Train with\na plan', 'Sets, rest timer and records as you go'],
  ['7-training', 'Watch yourself\nget stronger', 'Records, levels and every workout'],
  ['3-portal', 'Your portal,\nyour rules', 'Choose exactly what friends can see'],
  ['4-post', 'Share your wins', 'Post meals and workouts with friends'],
  ['5-messages', 'Stay close', 'Message friends, ask the AI coach'],
];

const W = 1080;
const H = 1920;
const PHONE_W = 760;
const PHONE_TOP = 520;
const RADIUS = 64;
const escape = (text) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;');

for (const [index, [file, title, subtitle]] of SHOTS.entries()) {
  const lines = title.split('\n');
  const background = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
    <defs>
      <radialGradient id="g" cx="0.2" cy="0.1" r="1"><stop offset="0" stop-color="#16324A"/><stop offset="0.7" stop-color="#0C0E14"/></radialGradient>
      <filter id="s" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="28"/></filter>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#g)"/>
    <text x="80" y="118" font-family="Inter" font-weight="700" font-size="30" letter-spacing="6" fill="#38BDF8">LIFEPORTAL</text>
    ${lines.map((line, i) => `<text x="80" y="${210 + i * 92}" font-family="Inter" font-weight="800" font-size="84" letter-spacing="-1.5" fill="#F4F5F8">${escape(line)}</text>`).join('')}
    <text x="80" y="${210 + lines.length * 92 + 8}" font-family="Inter" font-weight="500" font-size="38" fill="#9AA3B2">${escape(subtitle)}</text>
    <rect x="${(W - PHONE_W) / 2 - 6}" y="${PHONE_TOP + 24}" width="${PHONE_W + 12}" height="${H}" rx="${RADIUS + 6}" fill="#000" opacity="0.55" filter="url(#s)"/>
    <rect x="${(W - PHONE_W) / 2 - 10}" y="${PHONE_TOP - 10}" width="${PHONE_W + 20}" height="${H}" rx="${RADIUS + 10}" fill="#2A3446"/>
  </svg>`);
  const screen = await sharp(join(here, 'raw', `${file}.png`)).resize(PHONE_W).toBuffer();
  const { height } = await sharp(screen).metadata();
  const mask = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${PHONE_W}" height="${height}"><rect width="${PHONE_W}" height="${height}" rx="${RADIUS}" fill="#fff"/></svg>`);
  const rounded = await sharp(screen).composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
  const visible = Math.min(height, H - PHONE_TOP);
  const cropped = await sharp(rounded).extract({ left: 0, top: 0, width: PHONE_W, height: visible }).toBuffer();
  await sharp(background)
    .composite([{ input: cropped, left: (W - PHONE_W) / 2, top: PHONE_TOP }])
    .png()
    .toFile(join(out, `${index + 1}-${file.replace(/^\d-/, '')}.png`));
}
console.log(`wrote ${SHOTS.length} images to ${out}`);

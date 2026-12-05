/**
 * LP-74: the App Store product page's header (3840 × 1646): the name and line on the left, three
 * phone screens side by side on the right (never overlapping: a covered screen looks broken), all kept inside the middle so the search-results crop and
 * every orientation keep them. Made from the same raw screens as the screenshots.
 *
 *   npm i --no-save sharp && node e2e/store/header.mjs
 *
 * Writes apps/mobile/assets/store/appstore-header-3840x1646.png.
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, '../../apps/mobile/assets/store/appstore-header-3840x1646.png');
const W = 3840;
const H = 1646;
const PHONE_W = 520;
const RADIUS = 52;

async function phone(file) {
  const screen = await sharp(join(here, 'raw', `${file}.png`)).resize(PHONE_W).toBuffer();
  const { height } = await sharp(screen).metadata();
  const shown = Math.min(height, 1100);
  const cropped = await sharp(screen).extract({ left: 0, top: 0, width: PHONE_W, height: shown }).toBuffer();
  const mask = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${PHONE_W}" height="${shown}"><rect width="${PHONE_W}" height="${shown}" rx="${RADIUS}" fill="#fff"/></svg>`);
  const rounded = await sharp(cropped).composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();
  const frame = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${PHONE_W + 24}" height="${shown + 24}"><rect width="${PHONE_W + 24}" height="${shown + 24}" rx="${RADIUS + 12}" fill="#2A3446"/></svg>`);
  return sharp(frame).composite([{ input: rounded, left: 12, top: 12 }]).png().toBuffer();
}

const background = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}">
  <defs><radialGradient id="g" cx="0.3" cy="0.2" r="1"><stop offset="0" stop-color="#16324A"/><stop offset="0.75" stop-color="#0C0E14"/></radialGradient></defs>
  <rect width="${W}" height="${H}" fill="url(#g)"/>
  <text x="400" y="620" font-family="Inter" font-weight="700" font-size="64" letter-spacing="12" fill="#38BDF8">LIFEPORTAL</text>
  <text x="400" y="780" font-family="Inter" font-weight="800" font-size="150" letter-spacing="-3" fill="#F4F5F8">Life in one place</text>
  <text x="400" y="900" font-family="Inter" font-weight="500" font-size="68" fill="#9AA3B2">Food, training and friends.</text>
  <text x="400" y="990" font-family="Inter" font-weight="500" font-size="68" fill="#9AA3B2">Private until you share.</text>
</svg>`);

const [left, middle, right] = await Promise.all(['2-food', '1-home', '6-workout'].map(phone));
await sharp(background)
  // The text and the phones as one block with the same margin left and right (about 400 px), so
  // nothing leans and both crops keep it: 544 px per framed phone, 52 px between, the middle one higher.
  .composite([
    { input: left, left: 1752, top: 300 },
    { input: middle, left: 2348, top: 230 },
    { input: right, left: 2944, top: 300 },
  ])
  .png()
  .toFile(out);
console.log(`wrote ${out}`);

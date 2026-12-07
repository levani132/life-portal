/**
 * LP-74: the App Store product page's header (3840 × 1646): the name and line on the left, three
 * phone screens side by side on the right (never overlapping: a covered screen looks broken), all kept inside the middle so the search-results crop and
 * every orientation keep them. Made from the iPhone app's own screens (`raw-ios/`, see compose.mjs),
 * all three free to use, so nothing here needs a Plus note.
 *
 *   npm i --no-save sharp && node e2e/store/header.mjs
 *
 * Writes apps/mobile/assets/store/appstore-header-3840x1646.png, and the search-results asset
 * (3840 × 2560, 3:2): shown much smaller, so it has only the title, a short line and two bigger
 * phones: apps/mobile/assets/store/appstore-search-3840x2560.png.
 */
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, '../../apps/mobile/assets/store/appstore-header-3840x1646.png');
const W = 3840;
const H = 1646;

async function phone(file, PHONE_W = 520, maxHeight = 1100, RADIUS = 52) {
  const screen = await sharp(join(here, 'raw-ios', `${file}.png`)).resize(PHONE_W).toBuffer();
  const { height } = await sharp(screen).metadata();
  const shown = Math.min(height, maxHeight);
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

const [left, middle, right] = await Promise.all(['food', 'home', 'workout'].map((file) => phone(file)));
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

// Search results: 3840 × 2560. Two phones of 700 px with 72 px between them, the text beside them,
// the same margin (about 380 px) left and right.
const SW = 3840;
const SH = 2560;
const search = join(here, '../../apps/mobile/assets/store/appstore-search-3840x2560.png');
const searchBackground = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${SW}" height="${SH}">
  <defs><radialGradient id="g" cx="0.3" cy="0.25" r="1"><stop offset="0" stop-color="#16324A"/><stop offset="0.75" stop-color="#0C0E14"/></radialGradient></defs>
  <rect width="${SW}" height="${SH}" fill="url(#g)"/>
  <text x="380" y="980" font-family="Inter" font-weight="700" font-size="88" letter-spacing="16" fill="#38BDF8">LIFEPORTAL</text>
  <text x="380" y="1200" font-family="Inter" font-weight="800" font-size="210" letter-spacing="-4" fill="#F4F5F8">Life in</text>
  <text x="380" y="1420" font-family="Inter" font-weight="800" font-size="210" letter-spacing="-4" fill="#F4F5F8">one place</text>
  <text x="380" y="1580" font-family="Inter" font-weight="500" font-size="96" fill="#9AA3B2">Food, training, friends.</text>
</svg>`);
const [food, feed] = await Promise.all(['food', 'home'].map((file) => phone(file, 700, 1640, 70)));
await sharp(searchBackground)
  .composite([
    { input: food, left: 1988, top: 470 },
    { input: feed, left: 2748, top: 400 },
  ])
  .png()
  .toFile(search);
console.log(`wrote ${search}`);

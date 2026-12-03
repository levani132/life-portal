/**
 * LP-70: writes the app icons and launch screens of both native projects from the PNGs in this
 * folder, at the sizes the projects already have. Run after changing them:
 *   npm i --no-save sharp && node apps/mobile/assets/make-icons.cjs
 * (sharp is not a dependency: this runs only when the icon changes.)
 */
const { readdirSync, renameSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const sharp = require('sharp');

const here = __dirname;
const res = join(here, '../android/app/src/main/res');
const xcassets = join(here, '../ios/App/App/Assets.xcassets');
const BG = '#0C0E14';

const sizeOf = async (file) => {
  const { width, height } = await sharp(file).metadata();
  return { width, height };
};
const mask = (size, shape) =>
  Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}">${
      shape === 'round' ? `<circle cx="${size / 2}" cy="${size / 2}" r="${size / 2}"/>` : `<rect width="${size}" height="${size}" rx="${size * 0.22}"/>`
    }</svg>`,
  );

async function icon(file, shape) {
  const { width } = await sizeOf(file);
  const square = await sharp(join(here, 'icon-only.png')).resize(width, width).png().toBuffer();
  await sharp(square).composite([{ input: mask(width, shape), blend: 'dest-in' }]).png().toFile(`${file}.tmp`);
}

async function splash(file) {
  const { width, height } = await sizeOf(file);
  const side = Math.round(Math.min(width, height) * 0.45);
  const mark = await sharp(join(here, 'icon-foreground.png')).resize(side, side).png().toBuffer();
  await sharp({ create: { width, height, channels: 4, background: BG } })
    .composite([{ input: mark, gravity: 'centre' }])
    .png()
    .toFile(`${file}.tmp`);
}

async function main() {
  const jobs = [];
  for (const dir of readdirSync(res)) {
    for (const name of readdirSync(join(res, dir))) {
      const file = join(res, dir, name);
      if (name === 'ic_launcher.png') jobs.push([file, () => icon(file, 'square')]);
      else if (name === 'ic_launcher_round.png') jobs.push([file, () => icon(file, 'round')]);
      else if (name === 'ic_launcher_foreground.png')
        jobs.push([file, async () => {
          const { width } = await sizeOf(file);
          await sharp(join(here, 'icon-foreground.png')).resize(width, width).png().toFile(`${file}.tmp`);
        }]);
      else if (name === 'splash.png') jobs.push([file, () => splash(file)]);
    }
  }
  const appIcon = join(xcassets, 'AppIcon.appiconset/AppIcon-512@2x.png');
  jobs.push([appIcon, () => sharp(join(here, 'icon-only.png')).resize(1024, 1024).flatten({ background: BG }).removeAlpha().png().toFile(`${appIcon}.tmp`)]);
  for (const name of readdirSync(join(xcassets, 'Splash.imageset')).filter((n) => n.endsWith('.png'))) {
    const file = join(xcassets, 'Splash.imageset', name);
    jobs.push([file, () => splash(file)]);
  }
  // LP-140: iOS 18's dark and tinted home screens. Dark: the mark alone on a transparent square,
  // at the size it has on the light icon (the system draws the dark backdrop). Tinted: the same,
  // in grey (the system colours it). Android 13's themed icons: a one-colour silhouette.
  const iconMark = async (size) => {
    // The mark is 414 of 1024 wide in icon-foreground.png and 668 of 1024 in icon-only.png.
    const scaled = Math.round((size * 668) / 414);
    const offset = Math.round((scaled - size) / 2);
    return sharp(join(here, 'icon-foreground.png'))
      .resize(scaled, scaled)
      .extract({ left: offset, top: offset, width: size, height: size })
      .png()
      .toBuffer();
  };
  const darkIcon = join(xcassets, 'AppIcon.appiconset/AppIcon-dark.png');
  jobs.push([darkIcon, async () => sharp(await iconMark(1024)).png().toFile(`${darkIcon}.tmp`)]);
  const tintedIcon = join(xcassets, 'AppIcon.appiconset/AppIcon-tinted.png');
  jobs.push([tintedIcon, async () => sharp(await iconMark(1024)).grayscale().linear(1.6, 0).png().toFile(`${tintedIcon}.tmp`)]);
  for (const dir of readdirSync(res).filter((d) => d.startsWith('mipmap-') && !d.includes('anydpi'))) {
    const foreground = join(res, dir, 'ic_launcher_foreground.png');
    const monochrome = join(res, dir, 'ic_launcher_monochrome.png');
    jobs.push([monochrome, async () => {
      const { width } = await sizeOf(foreground);
      const alpha = await sharp(join(here, 'icon-foreground.png')).resize(width, width).ensureAlpha().extractChannel('alpha').toBuffer();
      await sharp({ create: { width, height: width, channels: 3, background: '#ffffff' } })
        .joinChannel(alpha)
        .png()
        .toFile(`${monochrome}.tmp`);
    }]);
  }
  for (const [file, run] of jobs) {
    await run();
    renameSync(`${file}.tmp`, file);
  }
  writeFileSync(join(res, 'values/ic_launcher_background.xml'), `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">${BG}</color>\n</resources>\n`);
  console.log(`wrote ${jobs.length} images`);
}
main();

/**
 * LP-237: which of the theme's two base roles reads best over a wallpaper's top colour, where the
 * header's name sits with no card behind it. A light theme's `ink` is dark, so over a dark picture
 * (Aurora, Nebula) the name takes the theme's `surface` instead; a dark theme the other way round.
 * Themes are data (spec 037), so the choice is measured, never assumed from light or dark.
 */
export type WallpaperInk = 'ink' | 'surface';

/** `#rrggbb` or `r g b` as three channels, or nothing when it is neither. */
function channels(colour: string): [number, number, number] | undefined {
  const value = colour.trim();
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(value);
  if (hex) return [parseInt(hex[1], 16), parseInt(hex[2], 16), parseInt(hex[3], 16)];
  const rgb = /^(\d{1,3}) (\d{1,3}) (\d{1,3})$/.exec(value);
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  return undefined;
}

/** WCAG relative luminance. */
function luminance([r, g, b]: [number, number, number]) {
  const linear = (c: number) => {
    const s = Math.min(255, c) / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

function contrast(a: [number, number, number], b: [number, number, number]) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** The role that contrasts more with `top`; `ink` whenever a colour cannot be read. */
export function wallpaperInk(top: string, ink: string, surface: string): WallpaperInk {
  const t = channels(top);
  const i = channels(ink);
  const s = channels(surface);
  if (!t || !i || !s) return 'ink';
  return contrast(s, t) > contrast(i, t) ? 'surface' : 'ink';
}

import { wallpaperInk } from './wallpaper-ink';

const LIGHT = { ink: '24 32 47', surface: '245 247 250' };
const DARK = { ink: '237 240 245', surface: '12 14 20' };

describe('wallpaperInk (LP-237)', () => {
  it('light theme over a dark top (Aurora) takes the surface', () => {
    expect(wallpaperInk('#041623', LIGHT.ink, LIGHT.surface)).toBe('surface');
  });
  it('light theme over a light top (Dusk) keeps the ink', () => {
    expect(wallpaperInk('#f6ad49', LIGHT.ink, LIGHT.surface)).toBe('ink');
  });
  it('dark theme over a dark top keeps the ink', () => {
    expect(wallpaperInk('#0b0617', DARK.ink, DARK.surface)).toBe('ink');
  });
  it('dark theme over a light top (Alpine) takes the surface', () => {
    expect(wallpaperInk('#bad5f4', DARK.ink, DARK.surface)).toBe('surface');
  });
  it('keeps the ink when a colour cannot be read', () => {
    expect(wallpaperInk('', LIGHT.ink, LIGHT.surface)).toBe('ink');
    expect(wallpaperInk('#041623', 'var(--x)', LIGHT.surface)).toBe('ink');
  });
});

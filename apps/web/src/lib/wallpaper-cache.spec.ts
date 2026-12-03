import { forgetWallpaper, keptWallpaper } from './wallpaper-cache';

const asApp = (on: boolean) => {
  (window as unknown as { Capacitor?: unknown }).Capacitor = on
    ? { isNativePlatform: () => true, getPlatform: () => 'ios', isPluginAvailable: (name: string) => name === 'Filesystem' }
    : undefined;
};

afterEach(() => {
  asApp(false);
  localStorage.clear();
});

it('draws the kept copy only for the same picture, and only in the app', () => {
  localStorage.setItem('lp.wallpaper.kept', JSON.stringify({ key: 'https://r2.example/u/1/wall.jpg', uri: 'file:///cache/wallpaper/own-1.jpg' }));
  expect(keptWallpaper('https://r2.example/u/1/wall.jpg')).toBeUndefined();
  asApp(true);
  expect(keptWallpaper('https://r2.example/u/1/wall.jpg')).toContain('wallpaper/own-1.jpg');
  // Another picture (someone else's portal, or a new wallpaper of yours) is never drawn from it.
  expect(keptWallpaper('https://r2.example/u/2/wall.jpg')).toBeUndefined();
});

it('forgets it on sign-out', async () => {
  localStorage.setItem('lp.wallpaper.kept', JSON.stringify({ key: 'k', uri: 'file:///cache/wallpaper/own-1.jpg' }));
  await forgetWallpaper();
  expect(localStorage.getItem('lp.wallpaper.kept')).toBeNull();
});

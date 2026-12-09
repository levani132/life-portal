import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { APP_ROUTE_ROOTS, isAppRoute } from './app-routes';

it('lists exactly the folders of src/app', () => {
  const dir = join(__dirname, '..', 'app');
  const folders = readdirSync(dir).filter((name) => !name.startsWith('.') && statSync(join(dir, name)).isDirectory());
  expect([...APP_ROUTE_ROOTS].sort()).toEqual(folders.sort());
});

it('knows real screens, home and portal addresses, and not made-up ones', () => {
  expect(isAppRoute('/')).toBe(true);
  expect(isAppRoute('/training')).toBe(true);
  expect(isAppRoute('/training/anything')).toBe(true);
  expect(isAppRoute('/@ana')).toBe(true);
  expect(isAppRoute('/no-such-page')).toBe(false);
  expect(isAppRoute('/trainingx')).toBe(false);
});

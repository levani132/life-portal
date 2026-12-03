import { isLight } from './native-status-bar';

it('tells light colours from dark ones', () => {
  expect(isLight('#f5f7fa')).toBe(true);
  expect(isLight('#ffffff')).toBe(true);
  expect(isLight('#0c0e14')).toBe(false);
  expect(isLight('#1e3a8a')).toBe(false);
  expect(isLight('not a colour')).toBe(false);
});

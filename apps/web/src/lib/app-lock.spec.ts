import { lockOnReturn, readAppLock, writeAppLock } from './app-lock';

afterEach(() => localStorage.clear());

it('is off until turned on, and ignores a stored value it does not know', () => {
  expect(readAppLock()).toEqual({ on: false, after: 60 });
  localStorage.setItem('lp.appLock', JSON.stringify({ on: true, after: 7 }));
  expect(readAppLock()).toEqual({ on: true, after: 60 });
  writeAppLock({ on: true, after: 300 });
  expect(readAppLock()).toEqual({ on: true, after: 300 });
});

it('asks at start, and on return only after the chosen time away', () => {
  const lock = { on: true, after: 60 };
  expect(lockOnReturn(lock, null, 1_000)).toBe(true);
  expect(lockOnReturn(lock, 0, 59_000)).toBe(false);
  expect(lockOnReturn(lock, 0, 60_000)).toBe(true);
  expect(lockOnReturn({ on: true, after: 0 }, 0, 1)).toBe(true);
  expect(lockOnReturn({ on: false, after: 0 }, null, 1)).toBe(false);
});

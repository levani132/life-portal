import { androidBack } from './native-shell';

afterEach(() => {
  document.body.innerHTML = '';
});

it('closes the dialog on top before going back', () => {
  document.body.innerHTML = '<div role="dialog" aria-modal="true"></div>';
  const keys: string[] = [];
  const onKey = (event: KeyboardEvent) => keys.push(event.key);
  window.addEventListener('keydown', onKey);
  const back = jest.spyOn(window.history, 'back').mockImplementation(() => undefined);
  const leave = jest.fn();
  androidBack(true, leave);
  expect(keys).toEqual(['Escape']);
  expect(back).not.toHaveBeenCalled();
  expect(leave).not.toHaveBeenCalled();
  window.removeEventListener('keydown', onKey);
  back.mockRestore();
});

it('goes back, or leaves the app at the start of the history', () => {
  const back = jest.spyOn(window.history, 'back').mockImplementation(() => undefined);
  const leave = jest.fn();
  window.history.pushState({}, '', '/x');
  androidBack(true, leave);
  expect(back).toHaveBeenCalledTimes(1);
  androidBack(false, leave);
  expect(leave).toHaveBeenCalledTimes(1);
  back.mockRestore();
});

import { visibleArea } from './native-keyboard';

describe('what is visible above the keyboard', () => {
  it('trusts the browser when it shrank the visible area', () => {
    expect(visibleArea({ height: 500, offsetTop: 0 }, 844, 0)).toEqual({ top: 0, height: 500 });
    expect(visibleArea({ height: 500, offsetTop: 12 }, 844, 330)).toEqual({ top: 12, height: 500 });
  });
  it('takes the app’s keyboard height when the web view did not shrink (the chat’s composer under the keyboard)', () => {
    expect(visibleArea({ height: 844, offsetTop: 0 }, 844, 336)).toEqual({ top: 0, height: 508 });
  });
});

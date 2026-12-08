import { act, fireEvent, render, screen } from '@testing-library/react';
import { getConsent, openConsentSettings } from '../lib/consent';
import { ConsentBanner } from './consent-banner';

let pathname = '/register';
let auth: { user: { id: string } | null; loading: boolean } = { user: null, loading: false };
jest.mock('next/navigation', () => ({ usePathname: () => pathname }));
jest.mock('../lib/auth-context', () => ({ useAuth: () => auth }));

afterEach(() => {
  localStorage.clear();
  pathname = '/register';
  auth = { user: null, loading: false };
  document.documentElement.removeAttribute('data-native');
});

const banner = () => screen.queryByRole('region', { name: 'Cookie choice' });

/** LP-290: the cookie choice on the public website pages. */
describe('ConsentBanner', () => {
  it('asks a signed-out visitor on a public page, with two equal choices and nothing ticked', () => {
    render(<ConsentBanner />);
    expect(banner()).not.toBeNull();
    const buttons = screen.getAllByRole('button');
    expect(buttons.map((button) => button.textContent)).toEqual(['Only necessary', 'Accept']);
    expect(buttons[0].className).toBe(buttons[1].className);
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.getByRole('link', { name: 'Privacy policy' }).getAttribute('href')).toBe('/privacy#cookies');
  });

  it('goes once answered, and keeps the answer', () => {
    render(<ConsentBanner />);
    fireEvent.click(screen.getByRole('button', { name: 'Only necessary' }));
    expect(banner()).toBeNull();
    expect(getConsent()?.marketing).toBe(false);
  });

  it('is not asked signed in, on an app screen, or in the native apps', () => {
    auth = { user: { id: 'u1' }, loading: false };
    const { unmount } = render(<ConsentBanner />);
    expect(banner()).toBeNull();
    unmount();

    auth = { user: null, loading: false };
    pathname = '/nutrition';
    render(<ConsentBanner />).unmount();
    expect(banner()).toBeNull();

    pathname = '/login';
    document.documentElement.setAttribute('data-native', 'ios');
    render(<ConsentBanner />);
    expect(banner()).toBeNull();
  });

  it('opens again from Cookie settings to change the choice', () => {
    auth = { user: { id: 'u1' }, loading: false };
    render(<ConsentBanner />);
    expect(banner()).toBeNull();
    act(() => openConsentSettings());
    fireEvent.click(screen.getByRole('button', { name: 'Accept' }));
    expect(banner()).toBeNull();
    expect(getConsent()?.marketing).toBe(true);
  });
});

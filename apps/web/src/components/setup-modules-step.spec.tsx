import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PortalPreferencesPanel } from './portal-preferences';
import { api } from '../lib/api';

/** Owner, 2026-12-03: which modules, who sees them and their order on Home are one setup step. */
const push = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));
jest.mock('../lib/api', () => ({ api: { put: jest.fn() } }));
jest.mock('../lib/hooks', () => ({
  revalidate: jest.fn(),
  useApi: () => ({
    data: {
      completedSetupSteps: [],
      selectedModules: ['nutrition', 'training'],
      moduleVisibility: { nutrition: 'private', training: 'private' },
      widgetOrder: ['nutrition', 'training'],
      access: { nutrition: true, training: true },
    },
  }),
}));
jest.mock('./apple-health', () => ({ AppleHealthPanel: () => null }));
jest.mock('./nutrition-onboarding', () => ({ NutritionOnboarding: () => null }));

it('asks for modules, their audience and their order on one screen, then goes to food', async () => {
  (api.put as jest.Mock).mockResolvedValue({});
  render(<PortalPreferencesPanel mode="setup" />);
  expect(await screen.findByRole('heading', { name: 'Your modules' })).toBeTruthy();
  // Each chosen module carries its audience and its place.
  fireEvent.change(screen.getByLabelText('Training audience'), { target: { value: 'friends' } });
  fireEvent.click(screen.getByRole('button', { name: 'Move Training up' }));
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  await waitFor(() => expect(api.put).toHaveBeenCalled());
  const body = (api.put as jest.Mock).mock.calls[0][1];
  expect(body.completedSetupSteps).toEqual(expect.arrayContaining(['modules', 'privacy', 'home']));
  expect(body.moduleVisibility.training).toBe('friends');
  expect(body.widgetOrder.indexOf('training')).toBeLessThan(body.widgetOrder.indexOf('nutrition'));
  // Straight to the next real step: no separate privacy or Home screen.
  expect(body.setupStep).toBe(3);
});

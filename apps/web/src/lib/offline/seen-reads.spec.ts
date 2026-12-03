import { keptSeen, seenReadKey } from './seen-reads';
import { offlineModuleOf } from './types';

it('keeps what was seen in Training, Food and Social, under that module', () => {
  expect(seenReadKey('/training/sessions?cursor=abc')).toBe('training:read:/training/sessions?cursor=abc');
  expect(seenReadKey('/nutrition/meal-plans')).toBe('nutrition:read:/nutrition/meal-plans');
  expect(seenReadKey('/posts/for-you')).toBe('social:read:/posts/for-you');
  expect(seenReadKey('/messages/conversations/abc/messages')).toBe('social:read:/messages/conversations/abc/messages');
  expect(offlineModuleOf(seenReadKey('/social/people/x')!)).toBe('social');
});

it('never keeps money, work, settings, admin or a search', () => {
  for (const path of ['/loans', '/cashflow/projection', '/stocks', '/items', '/spending', '/boards', '/personal', '/settings', '/people-admin', '/team/tasks', '/portal', '/dashboard', '/nutrition/foods?q=egg', '/social/search?q=ana', '/training/live-workout/key', '/postsx'])
    expect(seenReadKey(path)).toBeUndefined();
});

it('drops a profile’s widgets, which can show money', () => {
  expect(keptSeen({ displayName: 'Ana', widgets: [{ module: 'loans' }] })).toEqual({ displayName: 'Ana', widgets: [], widgetsWithheld: true });
  expect(keptSeen([1, 2])).toEqual([1, 2]);
});

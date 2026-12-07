/**
 * LP-256: anyone signed in reports a problem or an idea; only the developer reads the inbox and
 * makes a board task from a report.
 */
import type { FeedbackItem } from '@life-portal/shared-types';
import { FEEDBACK_PER_DAY } from '@life-portal/shared-types';
import { CONFIG } from '../apps/api/src/config/configuration';
import { startApi, type TestApi } from './harness';

let api: TestApi;
beforeAll(async () => {
  api = await startApi();
});
afterAll(() => api?.close());

describe('feedback', () => {
  it('takes a report from anyone and shows it only to the developer, with ids taken out of the path', async () => {
    const owner = await api.account('owner');
    api.app.get<{ developerUserId?: string }>(CONFIG).developerUserId = owner.id;
    const ana = await api.account('ana');

    const sent = await api.call<{ id: string }>(ana, 'POST', '/feedback', {
      kind: 'problem',
      text: 'The plan screen jumps when I scroll.',
      context: { path: '/posts/0123456789abcdef01234567?share=1', viewport: '390×844', theme: 'dark', standalone: true },
    });
    expect(sent.status).toBe(201);
    expect((await api.call(ana, 'POST', '/feedback', { kind: 'problem', text: '   ' })).status).toBe(400);

    // Not for anyone else.
    expect((await api.call(ana, 'GET', '/feedback')).status).toBe(403);

    const inbox = await api.call<FeedbackItem[]>(owner, 'GET', '/feedback');
    expect(inbox.status).toBe(200);
    const item = inbox.body.find((row) => row.id === sent.body.id)!;
    expect(item).toMatchObject({ kind: 'problem', text: 'The plan screen jumps when I scroll.', from: { userId: ana.id } });
    expect(item.context?.path).toBe('/posts/:id');

    // A task on the board, once; the report is then seen and leaves "New".
    const task = await api.call<{ ref: string }>(owner, 'POST', `/feedback/${item.id}/task`, {});
    expect(task.body.ref).toMatch(/^LP-\d+$/);
    expect((await api.call<{ ref: string }>(owner, 'POST', `/feedback/${item.id}/task`, {})).body.ref).toBe(task.body.ref);
    expect((await api.call<FeedbackItem[]>(owner, 'GET', '/feedback')).body.some((row) => row.id === item.id)).toBe(false);
    expect((await api.call<FeedbackItem[]>(owner, 'GET', '/feedback?all=1')).body.find((row) => row.id === item.id)?.taskRef).toBe(task.body.ref);
  });

  it(`stops at ${FEEDBACK_PER_DAY} reports a day`, async () => {
    const ben = await api.account('ben');
    for (let i = 0; i < FEEDBACK_PER_DAY; i++) await api.call(ben, 'POST', '/feedback', { kind: 'idea', text: `Idea ${i}` });
    const over = await api.call<{ code: string }>(ben, 'POST', '/feedback', { kind: 'idea', text: 'One more' });
    expect(over.status).toBe(429);
    expect(over.body.code).toBe('FEEDBACK_LIMIT');
  });
});

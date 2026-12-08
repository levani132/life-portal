/**
 * Spec 049: the team's board through the real API and Mongo. Only the developer and the team
 * group reach it; it starts with its epics and test tasks; tasks move, take comments and bugs;
 * a signed GitHub delivery links a commit to the task it names with its CI and web deploy; the
 * assistant connector logs work; the roadmap counts an epic's tasks.
 */
import { createHmac } from 'node:crypto';
import type { Roadmap, TeamBoard, TeamIntegrations, TeamTask } from '@life-portal/shared-types';
import { CONFIG } from '../apps/api/src/config/configuration';
import { startApi, type Account, type TestApi } from './harness';

let api: TestApi;
beforeAll(async () => {
  api = await startApi();
});
afterAll(() => api?.close());

const intoTeam = (who: Account) => api.db.collection('users').updateOne({ email: who.email }, { $set: { cohort: 'team' } });

async function connector(who: Account) {
  const token = (await api.call<{ token: string }>(who, 'POST', '/mcp/token')).body.token;
  return async (tool: string, args: Record<string, unknown> = {}) => {
    const response = await fetch(`${api.url}/mcp/call`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token, tool, arguments: args }) });
    return { status: response.status, body: (await response.json()) as { result?: Record<string, unknown> } };
  };
}

describe('the team board', () => {
  it('is the team’s alone, starts with its epics and tests, and moves tasks with comments and bugs', async () => {
    const owner = await api.account('owner');
    const tester = await api.account('tester');
    const stranger = await api.account('stranger');
    api.app.get<{ developerUserId?: string }>(CONFIG).developerUserId = owner.id;
    await intoTeam(tester);

    expect((await api.call(stranger, 'GET', '/team/board')).status).toBe(403);
    const board = (await api.call<TeamBoard>(tester, 'GET', '/team/board')).body;
    expect(board.epics.map((epic) => epic.key)).toContain('portal');
    expect(board.tasks.filter((task) => task.kind === 'test')).toHaveLength(30);
    expect(board.people.map((person) => person.id).sort()).toEqual([owner.id, tester.id].sort());
    // The team has every feature, like the developer.
    expect((await api.call<{ cohort: string; access: Record<string, boolean> }>(tester, 'GET', '/portal')).body.access.training).toBe(true);

    const portal = board.epics.find((epic) => epic.key === 'portal')!;
    const made = await api.call<TeamTask>(owner, 'POST', '/team/tasks', { title: 'Wallpaper picker', epicId: portal.id, status: 'inProgress', assigneeId: owner.id });
    expect(made.status).toBe(201);
    expect(made.body.ref).toMatch(/^LP-\d+$/);
    // Only team members can be assigned.
    expect((await api.call(owner, 'PATCH', `/team/tasks/${made.body.ref}`, { assigneeId: stranger.id })).status).toBe(400);

    const moved = await api.call<TeamTask>(owner, 'PATCH', `/team/tasks/${made.body.ref}`, { status: 'toTest' });
    expect(moved.body.status).toBe('toTest');
    await api.call(tester, 'PATCH', `/team/tasks/${made.body.ref}`, { status: 'testing' });
    const bug = await api.call<TeamTask>(tester, 'POST', '/team/bugs', { title: 'Picker cut off on a small phone', foundInId: made.body.id, context: { path: '/profile', viewport: '320x568', theme: 'dark' } });
    expect(bug.body).toMatchObject({ kind: 'bug', status: 'todo', context: { path: '/profile' } });
    const commented = await api.call<TeamTask>(tester, 'POST', `/team/tasks/${made.body.ref}/comments`, { text: 'Works in light mode.' });
    expect(commented.body.comments[0]).toMatchObject({ text: 'Works in light mode.', author: { id: tester.id } });
    expect(commented.body.bugs.map((each) => each.ref)).toEqual([bug.body.ref]);

    // The roadmap counts the epic's tasks.
    const roadmap = (await api.call<Roadmap>(tester, 'GET', '/roadmap')).body;
    expect(roadmap.steps.find((step) => step.epic === 'portal')?.progress?.total).toBeGreaterThanOrEqual(4);
    expect((await api.call(stranger, 'GET', '/roadmap')).status).toBe(403);
  });

  it('blocks a task on another and frees it, back to To do, when that one is done', async () => {
    const owner = await api.account('blocker-owner');
    api.app.get<{ developerUserId?: string }>(CONFIG).developerUserId = owner.id;
    const account = (await api.call<TeamTask>(owner, 'POST', '/team/tasks', { title: 'Apple developer account' })).body;
    const push = (await api.call<TeamTask>(owner, 'POST', '/team/tasks', { title: 'Push on iPhone', blockedById: account.id })).body;
    expect(push).toMatchObject({ status: 'blocked', blockedBy: { ref: account.ref } });
    const widget = (await api.call<TeamTask>(owner, 'POST', '/team/tasks', { title: 'Home screen widget', status: 'inProgress' })).body;
    // Naming what it waits for blocks it; a task cannot wait for itself.
    expect((await api.call<TeamTask>(owner, 'PATCH', `/team/tasks/${widget.ref}`, { blockedById: account.id })).body.status).toBe('blocked');
    expect((await api.call(owner, 'PATCH', `/team/tasks/${widget.ref}`, { blockedById: widget.id })).status).toBe(400);
    // LP-219: nor for something that already waits for it, directly or through a chain.
    expect((await api.call(owner, 'PATCH', `/team/tasks/${account.ref}`, { blockedById: push.id })).status).toBe(400);
    const tests = (await api.call<TeamTask>(owner, 'POST', '/team/tasks', { title: 'Push tests', blockedById: push.id })).body;
    expect((await api.call(owner, 'PATCH', `/team/tasks/${account.ref}`, { blockedById: tests.id })).status).toBe(400);
    expect((await api.call<TeamTask>(owner, 'GET', `/team/tasks/${account.ref}`)).body.status).toBe('todo');
    expect((await api.call<TeamTask>(owner, 'GET', `/team/tasks/${account.ref}`)).body.blocking.map((task) => task.ref)).toEqual([push.ref, widget.ref]);
    const board = (await api.call<TeamBoard>(owner, 'GET', '/team/board')).body;
    expect(board.tasks.find((task) => task.ref === push.ref)?.blockedBy?.ref).toBe(account.ref);

    await api.call(owner, 'POST', `/team/tasks/${account.ref}/move`, { status: 'done' });
    const freed = (await api.call<TeamTask>(owner, 'GET', `/team/tasks/${push.ref}`)).body;
    expect(freed.status).toBe('todo');
    expect(freed.blockedBy).toBeUndefined();
    expect(freed.comments.at(-1)?.text).toContain(`${account.ref}`);
    expect((await api.call<TeamTask>(owner, 'GET', `/team/tasks/${widget.ref}`)).body.status).toBe('todo');
  });

  it('moves a dragged card to another column and place, without touching the others’ updated time', async () => {
    const owner = await api.account('owner');
    const stranger = await api.account('stranger');
    api.app.get<{ developerUserId?: string }>(CONFIG).developerUserId = owner.id;
    const make = async (title: string) => (await api.call<TeamTask>(owner, 'POST', '/team/tasks', { title, status: 'todo' })).body.ref;
    const a = await make('Drag A');
    const b = await make('Drag B');
    const c = await make('Drag C');
    const order = async (status: string) =>
      (await api.call<TeamBoard>(owner, 'GET', '/team/board')).body.tasks.filter((task) => task.status === status && task.title.startsWith('Drag ')).map((task) => task.title);
    // Newest first until placed.
    expect(await order('todo')).toEqual(['Drag C', 'Drag B', 'Drag A']);
    const before = (await api.db.collection('team_tasks').findOne({ title: 'Drag B' }))?.['updatedAt'];
    // A to the top of To do, before C.
    expect((await api.call(owner, 'POST', `/team/tasks/${a}/move`, { status: 'todo', beforeRef: c })).status).toBe(201);
    expect(await order('todo')).toEqual(['Drag A', 'Drag C', 'Drag B']);
    expect((await api.db.collection('team_tasks').findOne({ title: 'Drag B' }))?.['updatedAt']).toEqual(before);
    // C to In progress (the end of the column), which also changes its status.
    await api.call(owner, 'POST', `/team/tasks/${c}/move`, { status: 'inProgress' });
    expect(await order('inProgress')).toEqual(['Drag C']);
    expect(await order('todo')).toEqual(['Drag A', 'Drag B']);
    expect((await api.call(owner, 'POST', `/team/tasks/${b}/move`, { status: 'nowhere' })).status).toBe(400);
    expect((await api.call(stranger, 'POST', `/team/tasks/${b}/move`, { status: 'done' })).status).toBe(403);
  });

  it('links a signed GitHub delivery to the task its commit names, and refuses an unsigned one', async () => {
    const owner = await api.account('owner');
    const tester = await api.account('tester');
    api.app.get<{ developerUserId?: string }>(CONFIG).developerUserId = owner.id;
    await intoTeam(tester);
    // Only the developer connects GitHub; the secret is answered once.
    expect((await api.call(tester, 'POST', '/team/integrations/github')).status).toBe(403);
    const { secret } = (await api.call<{ secret: string }>(owner, 'POST', '/team/integrations/github')).body;
    expect(secret).toMatch(/^[0-9a-f]{48}$/);
    const integrations = (await api.call<TeamIntegrations>(tester, 'GET', '/team/integrations')).body;
    expect(JSON.stringify(integrations)).not.toContain(secret);
    // The full address on the API's own host, to paste into GitHub.
    expect(integrations.github.webhookUrl).toBe(`${api.url}/team/github`);

    const task = (await api.call<TeamTask>(owner, 'POST', '/team/tasks', { title: 'Linked work' })).body;
    const deliver = async (event: string, payload: unknown, key = secret) => {
      const body = JSON.stringify(payload);
      const signature = `sha256=${createHmac('sha256', key).update(body).digest('hex')}`;
      const response = await fetch(`${api.url}/team/github`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-github-event': event, 'x-hub-signature-256': signature }, body });
      return response.status;
    };
    expect(await deliver('push', { commits: [{ id: 'abc1234', message: `Fix it\n\n${task.ref}`, url: 'https://github.com/x/y/commit/abc1234', timestamp: new Date().toISOString() }] }, 'wrong')).toBe(401);
    expect(await deliver('push', { commits: [{ id: 'abc1234', message: `Fix it\n\n${task.ref}`, url: 'https://github.com/x/y/commit/abc1234', timestamp: new Date().toISOString() }] })).toBe(200);
    expect(await deliver('workflow_run', { workflow_run: { head_sha: 'abc1234', status: 'completed', conclusion: 'success' } })).toBe(200);
    expect(await deliver('deployment_status', { deployment: { sha: 'abc1234', environment: 'Production' }, deployment_status: { state: 'success' } })).toBe(200);

    const read = (await api.call<TeamTask>(tester, 'GET', `/team/tasks/${task.ref}`)).body;
    expect(read.commits[0]).toMatchObject({ sha: 'abc1234', ci: 'success', web: 'ready' });
    expect((await api.call<TeamBoard>(tester, 'GET', '/team/board')).body.tasks.find((each) => each.ref === task.ref)?.latestCommit).toMatchObject({ sha: 'abc1234', ci: 'success' });

    // LP-174: a failing workflow, then its re-run passing; each with its link.
    const e2e = (attempt: number, status: string, conclusion: string | null) => ({
      workflow_run: { head_sha: 'abc1234', name: 'e2e', id: 77, run_attempt: attempt, status, conclusion, html_url: `https://github.com/x/y/actions/runs/77/attempts/${attempt}` },
    });
    expect(await deliver('workflow_run', e2e(1, 'completed', 'failure'))).toBe(200);
    expect(await deliver('deployment_status', { deployment: { sha: 'abc1234', environment: 'Production' }, deployment_status: { state: 'success', target_url: 'https://vercel.com/x/y/abc', log_url: 'javascript:alert(1)' } })).toBe(200);
    let commit = (await api.call<TeamTask>(tester, 'GET', `/team/tasks/${task.ref}`)).body.commits[0];
    expect(commit.ci).toBe('failure');
    expect(commit.checks?.find((check) => check.name === 'e2e')).toEqual({ name: 'e2e', state: 'failure', url: 'https://github.com/x/y/actions/runs/77/attempts/1' });
    // Only an https link is kept: the unsafe log link is ignored for the plain one.
    expect(commit.webUrl).toBe('https://vercel.com/x/y/abc');
    expect(await deliver('workflow_run', e2e(2, 'in_progress', null))).toBe(200);
    expect(await deliver('workflow_run', e2e(2, 'completed', 'success'))).toBe(200);
    // A late copy of the first attempt changes nothing.
    expect(await deliver('workflow_run', e2e(1, 'completed', 'failure'))).toBe(200);
    commit = (await api.call<TeamTask>(tester, 'GET', `/team/tasks/${task.ref}`)).body.commits[0];
    expect(commit.ci).toBe('success');
    expect(commit.checks?.find((check) => check.name === 'e2e')?.url).toContain('/attempts/2');
  });

  it('lets an assistant log work through the connector, for the team only', async () => {
    const owner = await api.account('owner');
    const stranger = await api.account('stranger');
    api.app.get<{ developerUserId?: string }>(CONFIG).developerUserId = owner.id;
    const call = await connector(owner);
    const made = await call('create_team_task', { title: 'Logged by an assistant', status: 'aiTest', epic: 'portal', description: 'Check the picker.' });
    expect(made.status).toBe(201);
    const ref = String(made.body.result?.['ref']);
    expect((await call('comment_on_team_task', { ref, text: 'Pushed in abc1234.' })).status).toBe(201);
    const read = (await call('get_team_task', { ref })).body.result as unknown as TeamTask;
    expect(read.comments[0]).toMatchObject({ text: 'Pushed in abc1234.', viaAssistant: true });
    // LP-217: the assistant's test. A verdict is kept as the task moves on, cleared by "none" and
    // dropped when the task comes back for another test (by an edit or by a drag).
    expect((await call('update_team_task', { ref, status: 'aiTest', aiVerdict: 'blocked' })).body.result).toMatchObject({ status: 'aiTest', aiVerdict: 'blocked' });
    expect((await call('update_team_task', { ref, status: 'toTest', aiVerdict: 'tested' })).body.result).toMatchObject({ status: 'toTest', aiVerdict: 'tested' });
    expect((await call('list_team_board', { status: 'toTest' })).body.result?.['tasks']).toContainEqual(expect.objectContaining({ ref, aiVerdict: 'tested' }));
    expect((await call('update_team_task', { ref, aiVerdict: 'passed' })).status).toBe(400);
    expect((await call('update_team_task', { ref, status: 'aiTest' })).body.result).not.toHaveProperty('aiVerdict');
    await call('update_team_task', { ref, status: 'toTest', aiVerdict: 'cannot' });
    await api.call(owner, 'POST', `/team/tasks/${ref}/move`, { status: 'aiTest' });
    expect((await api.call<TeamTask>(owner, 'GET', `/team/tasks/${ref}`)).body.aiVerdict).toBeUndefined();
    expect((await api.call<TeamTask>(owner, 'PATCH', `/team/tasks/${ref}`, { aiVerdict: 'tested' })).body.aiVerdict).toBe('tested');
    expect((await call('update_team_task', { ref, aiVerdict: 'none' })).body.result).not.toHaveProperty('aiVerdict');
    expect((await api.call(owner, 'PATCH', `/team/tasks/${ref}`, { aiVerdict: 'passed' })).status).toBe(400);
    expect((await call('update_team_task', { ref, status: 'done' })).body.result).toMatchObject({ status: 'done' });
    // Priorities: 3 when unset; the assistant and the app can set 1–5, nothing else.
    expect(read.priority).toBe(3);
    expect((await call('update_team_task', { ref, priority: 1 })).body.result).toMatchObject({ priority: 1 });
    expect((await call('update_team_task', { ref, priority: 9 })).status).toBe(400);
    expect((await call('update_team_task', { ref, priority: '2' })).body.result).toMatchObject({ priority: 2 });
    expect((await api.call<TeamTask>(owner, 'PATCH', `/team/tasks/${ref}`, { priority: 5 })).body.priority).toBe(5);
    expect((await api.call(owner, 'PATCH', `/team/tasks/${ref}`, { priority: 0 })).status).toBe(400);
    // An epic made by the assistant takes tasks by its key.
    const epic = (await call('create_team_epic', { name: 'Barcode scanner' })).body.result;
    expect(epic).toMatchObject({ key: 'barcode-scanner' });
    expect((await call('create_team_task', { title: 'Camera view', epic: 'barcode-scanner' })).status).toBe(201);
    expect((await (await connector(stranger))('list_team_board')).status).toBe(403);
  });
});

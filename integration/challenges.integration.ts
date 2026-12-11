/**
 * Spec 057, slice 2: a challenge in a group chat. Each person is scored against their own
 * targets; others see ticks and totals only; joining closes after the first day; the card in the
 * chat shows the standings as they are when read.
 */
import { randomUUID } from 'node:crypto';
import type { ChallengeView, ChatMessage, MessagesPage } from '@life-portal/shared-types';
import { addDays } from '@life-portal/shared-domain';
import { startApi, type Account, type TestApi } from './harness';

let api: TestApi;
beforeAll(async () => {
  api = await startApi();
});
afterAll(() => api?.close());

const today = new Date().toISOString().slice(0, 10);
async function befriend(a: Account, b: Account) {
  await api.call(a, 'PUT', `/social/connections/${b.id}`, { action: 'request' });
  await api.call(b, 'PUT', `/social/connections/${a.id}`, { action: 'accept' });
}
/**
 * The view as text for "no private figure leaks" checks, without ids, usernames, photo links and
 * timestamps: those carry random hex or a time's milliseconds and can contain any digits
 * ("…2112408…" holds 1240), which failed the check at random (LP-346). Keys and every other value
 * stay in.
 */
function leakText(view: unknown): string {
  return JSON.stringify(view, (key, value: unknown) => {
    if (key === 'username' || key === 'avatarUrl') return undefined;
    if (typeof value === 'string' && (/^[0-9a-f]{24}$/i.test(value) || /^\d{4}-\d{2}-\d{2}T/.test(value))) return undefined;
    return value;
  });
}
async function food(who: Account) {
  return (await api.call<{ id: string }>(who, 'POST', '/nutrition/foods', { name: 'Shake', unit: 'g', servingSize: 100, entryMode: 'per_100', energyKcal: 400, proteinMg: 40_000, fatMg: 5_000, carbMg: 40_000 })).body.id;
}

it('runs a workout race in a group, shows it in the chat, and keeps the diary private', async () => {
  const [ana, beka, cara, outsider] = await Promise.all(['ana', 'beka', 'cara', 'out'].map((name) => api.account(`challenge-${name}`)));
  for (const who of [ana, beka, cara, outsider]) await api.call(who, 'GET', '/social/me');
  await befriend(ana, beka);
  await befriend(ana, cara);
  const group = (await api.call<{ id: string }>(ana, 'POST', '/messages/groups', { title: 'Race', memberIds: [beka.id, cara.id] })).body.id;

  // Start a workouts race today; its card goes into the chat.
  const started = await api.call<{ challenge: ChallengeView; message: ChatMessage }>(ana, 'POST', `/challenges?today=${today}`, { groupId: group, metric: 'workouts', days: 7, startDay: today });
  expect(started.status).toBe(201);
  const id = started.body.challenge.id;
  expect(started.body.challenge).toMatchObject({ title: 'Workouts, 7 days', status: 'running', dayNumber: 1, joined: true, canJoin: true });
  const card = (await api.call<MessagesPage>(beka, 'GET', `/messages/conversations/${group}/messages`)).body.messages.find((message) => message.kind === 'challenge');
  expect(card).toMatchObject({ card: 'invite', challenge: { id, joined: false } });

  // Someone outside the group sees nothing of it.
  expect((await api.call(outsider, 'GET', `/challenges/${id}?today=${today}`)).status).toBe(404);
  expect((await api.call(outsider, 'POST', `/challenges/${id}/join?today=${today}`)).status).toBe(404);

  // Beka joins and trains; Cara joins and doesn't.
  await api.call(beka, 'POST', `/challenges/${id}/join?today=${today}`);
  await api.call(cara, 'POST', `/challenges/${id}/join?today=${today}`);
  const press = (await api.call<{ id: string }>(beka, 'POST', '/training/exercises', { name: 'Race press', primaryMuscles: ['chest'], equipmentType: 'barbell', measure: 'weight_reps' })).body.id;
  const session = (await api.call<{ id: string }>(beka, 'POST', '/training/sessions', { requestId: randomUUID(), day: today })).body.id;
  const row = (await api.call<{ id: string }>(beka, 'POST', `/training/sessions/${session}/exercises`, { requestId: randomUUID(), exerciseId: press })).body.id;
  await api.call(beka, 'POST', `/training/sessions/${session}/exercises/${row}/sets`, { requestId: randomUUID(), reps: 5, weightGrams: 80_000 });
  await api.call(beka, 'POST', `/training/sessions/${session}/finish`, { endedAt: new Date().toISOString() });

  const view = (await api.call<ChallengeView>(cara, 'GET', `/challenges/${id}?today=${today}`)).body;
  expect(view.standings[0]).toMatchObject({ person: { userId: beka.id }, total: 1, rank: 1, ticks: ['hit'] });
  // Today is open, never a miss, for those who haven't trained yet.
  expect(view.standings.find((standing) => standing.person.userId === cara.id)).toMatchObject({ total: 0, rank: 2, ticks: ['open'] });
  // Nothing of the workout itself is in it.
  expect(JSON.stringify(view)).not.toContain('80000');
  expect(JSON.stringify(view)).not.toContain('Race press');

  // Sharing the standings drops a live card into the chat.
  const shared = (await api.call<ChatMessage>(cara, 'POST', `/challenges/${id}/share`)).body;
  expect(shared).toMatchObject({ kind: 'challenge', card: 'standings', challenge: { id } });

  // After the first day nobody new joins; leaving takes you out.
  expect((await api.call(outsider, 'GET', `/challenges?groupId=${group}&today=${today}`)).status).toBe(404);
  expect((await api.call(cara, 'POST', `/challenges/${id}/join?today=${addDays(today, 1)}`)).status).toBe(403);
  const left = (await api.call<ChallengeView>(cara, 'DELETE', `/challenges/${id}/join?today=${today}`)).body;
  expect(left.participants.map((person) => person.userId).sort()).toEqual([ana.id, beka.id].sort());
});

it('scores protein against each person’s own target', async () => {
  const [ana, beka] = await Promise.all(['pa', 'pb'].map((name) => api.account(`protein-${name}`)));
  for (const who of [ana, beka]) await api.call(who, 'GET', '/social/me');
  await befriend(ana, beka);
  // Different targets: Ana 100 g, Beka 200 g.
  for (const [who, protein] of [[ana, 100], [beka, 200]] as const) {
    await api.call(who, 'PUT', '/nutrition/profile', { sex: 'female', heightCm: 170, birthDate: '1995-01-01', proteinOverrideG: protein });
    await api.call(who, 'PUT', '/nutrition/weigh-ins', { day: addDays(today, -1), weightGrams: 70_000 });
  }
  const group = (await api.call<{ id: string }>(ana, 'POST', '/messages/groups', { title: 'Protein', memberIds: [beka.id] })).body.id;
  const id = (await api.call<{ challenge: ChallengeView }>(ana, 'POST', `/challenges?today=${today}`, { groupId: group, metric: 'protein', days: 7, startDay: today })).body.challenge.id;
  await api.call(beka, 'POST', `/challenges/${id}/join?today=${today}`);
  // Both eat 120 g of protein: Ana reaches hers, Beka does not.
  for (const who of [ana, beka]) await api.call(who, 'POST', '/nutrition/entries', { day: today, slot: 'lunch', foodId: await food(who), amount: 300 });
  const view = (await api.call<ChallengeView>(beka, 'GET', `/challenges/${id}?today=${today}`)).body;
  expect(view.standings.map((standing) => [standing.person.userId, standing.total, standing.ticks[0]])).toEqual([
    [ana.id, 1, 'hit'],
    [beka.id, 0, 'open'],
  ]);
  expect(leakText(view)).not.toMatch(/120|proteinG|target/);
});

it('duels two friends in their direct chat', async () => {
  const [ana, beka] = await Promise.all(['da', 'db'].map((name) => api.account(`duel-${name}`)));
  for (const who of [ana, beka]) await api.call(who, 'GET', '/social/me');
  await befriend(ana, beka);
  const chat = (await api.call<{ id: string }>(ana, 'POST', '/messages/conversations', { userId: beka.id })).body.id;
  const started = (await api.call<{ challenge: ChallengeView }>(ana, 'POST', `/challenges?today=${today}`, { groupId: chat, metric: 'logging', days: 7, startDay: today })).body.challenge;
  expect(started).toMatchObject({ duel: true, joined: true });
  const card = (await api.call<MessagesPage>(beka, 'GET', `/messages/conversations/${chat}/messages`)).body.messages.find((message) => message.kind === 'challenge');
  expect(card?.challenge).toMatchObject({ id: started.id, duel: true });
  expect((await api.call<ChallengeView>(beka, 'POST', `/challenges/${started.id}/join?today=${today}`)).body.participants).toHaveLength(2);
});

it('runs a calorie deficit with the creator’s deficit and floor, against each person’s maintenance', async () => {
  const [ana, beka] = await Promise.all(['fa', 'fb'].map((name) => api.account(`deficit-${name}`)));
  for (const who of [ana, beka]) {
    await api.call(who, 'GET', '/social/me');
    await api.call(who, 'PUT', '/nutrition/profile', { sex: 'male', heightCm: 185, birthDate: '1990-01-01' });
    await api.call(who, 'PUT', '/nutrition/weigh-ins', { day: addDays(today, -1), weightGrams: 90_000 });
  }
  await befriend(ana, beka);
  const group = (await api.call<{ id: string }>(ana, 'POST', '/messages/groups', { title: 'Cut', memberIds: [beka.id] })).body.id;
  // The floor may be raised but never set under 1,200 kcal.
  const low = await api.call(ana, 'POST', `/challenges?today=${today}`, { groupId: group, metric: 'deficit', days: 7, startDay: today, rules: { deficitKcal: 300, floorKcal: 1000 } });
  expect(low.status).toBe(400);
  const started = (await api.call<{ challenge: ChallengeView }>(ana, 'POST', `/challenges?today=${today}`, { groupId: group, metric: 'deficit', days: 7, startDay: today, rules: { deficitKcal: 400, floorKcal: 1300 } })).body.challenge;
  expect(started.rules).toEqual({ deficitKcal: 400, floorKcal: 1300 });
  await api.call(beka, 'POST', `/challenges/${started.id}/join?today=${today}`);
  // Ana eats 1,600 kcal: in the deficit, over the floor. Beka eats 1,240: under the floor.
  await api.call(ana, 'POST', '/nutrition/entries', { day: today, slot: 'lunch', foodId: await food(ana), amount: 400 });
  await api.call(beka, 'POST', '/nutrition/entries', { day: today, slot: 'lunch', foodId: await food(beka), amount: 310 });
  const view = (await api.call<ChallengeView>(beka, 'GET', `/challenges/${started.id}?today=${today}`)).body;
  expect(view.standings.map((standing) => [standing.person.userId, standing.total])).toEqual([
    [ana.id, 1],
    [beka.id, 0],
  ]);
  expect(leakText(view)).not.toMatch(/1600|1240|maintenance|eatenKcal/);
});

describe('formats and moments (spec 057, slice 3)', () => {
  const service = async () => {
    const { ChallengesService } = await import('../apps/api/src/challenges/challenges.module');
    return api.app.get(ChallengesService);
  };
  async function pair(prefix: string) {
    const [ana, beka] = await Promise.all(['a', 'b'].map((name) => api.account(`${prefix}-${name}`)));
    for (const who of [ana, beka]) await api.call(who, 'GET', '/social/me');
    await befriend(ana, beka);
    const group = (await api.call<{ id: string }>(ana, 'POST', '/messages/groups', { title: prefix, memberIds: [beka.id] })).body.id;
    return { ana, beka, group };
  }
  /** A challenge as if made days ago (creating one in the past is not allowed). */
  async function past(group: string, people: string[], fields: Record<string, unknown>) {
    const { insertedId } = await api.db.collection('challenges').insertOne({ groupId: group, title: 'Past', metric: 'logging', participants: people.map((userId) => ({ userId, joinedAt: new Date() })), createdAt: new Date(), updatedAt: new Date(), ...fields });
    return String(insertedId);
  }

  it('makes a team goal with a target, and shows the group’s total', async () => {
    const { ana, beka, group } = await pair('team');
    expect((await api.call(ana, 'POST', `/challenges?today=${today}`, { groupId: group, metric: 'logging', days: 7, startDay: today, format: 'team' })).status).toBe(400);
    const made = (await api.call<{ challenge: ChallengeView }>(ana, 'POST', `/challenges?today=${today}`, { groupId: group, metric: 'logging', days: 7, startDay: today, format: 'team', target: 10 })).body.challenge;
    expect(made).toMatchObject({ format: 'team', title: 'Team goal: Logging days, 7 days', team: { total: 0, target: 10, reached: false } });
    await api.call(beka, 'POST', `/challenges/${made.id}/join?today=${today}`);
    for (const who of [ana, beka]) await api.call(who, 'POST', '/nutrition/entries', { day: today, slot: 'lunch', foodId: await food(who), amount: 300 });
    expect((await api.call<ChallengeView>(ana, 'GET', `/challenges/${made.id}?today=${today}`)).body.team).toEqual({ total: 2, target: 10, reached: false });
  });

  it('posts the results once a challenge is over, and awards Finisher and Winner', async () => {
    const { ana, beka, group } = await pair('results');
    const start = addDays(today, -9);
    const id = await past(group, [ana.id, beka.id], { format: 'race', startDay: start, endDay: addDays(start, 6), days: 7 });
    // Beka logged two full days, Ana one.
    for (const [who, count] of [[beka, 2], [ana, 1]] as const) {
      for (let index = 0; index < count; index += 1) await api.call(who, 'POST', '/nutrition/entries', { day: addDays(start, index), slot: 'lunch', foodId: await food(who), amount: 300 });
    }
    const challenges = await service();
    expect((await challenges.moments(new Date())).results).toBeGreaterThanOrEqual(1);
    // Once only.
    await challenges.moments(new Date());
    const cards = (await api.call<MessagesPage>(ana, 'GET', `/messages/conversations/${group}/messages`)).body.messages.filter((message) => message.kind === 'challenge' && message.challenge?.id === id);
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({ card: 'results', auto: true, challenge: { status: 'finished', outcome: { winners: [beka.id] } } });
    expect(cards[0].sender).toBeUndefined();

    const badges = async (who: typeof ana) => {
      await api.call(who, 'POST', `/badges/check?today=${today}`);
      return (await api.db.collection('badge_awards').find({ userId: who.id }).toArray()).map((row) => `${row['badgeId']}:${row['tier']}`);
    };
    expect(await badges(beka)).toEqual(expect.arrayContaining(['challengeFinisher:1', 'challengeWinner:1']));
    const anas = await badges(ana);
    expect(anas).toContain('challengeFinisher:1');
    expect(anas).not.toContain('challengeWinner:1');
  });

  it('posts the standings on Monday morning, and nudges a survivor in the evening, once each', async () => {
    const { ana, beka, group } = await pair('moments');
    const monday = new Date(`${today}T08:00:00Z`);
    monday.setUTCDate(monday.getUTCDate() + ((8 - monday.getUTCDay()) % 7 || 7));
    const mondayDay = monday.toISOString().slice(0, 10);
    const weekly = await past(group, [ana.id, beka.id], { startDay: addDays(mondayDay, -3), endDay: addDays(mondayDay, 3), days: 7 });
    const challenges = await service();
    await challenges.moments(monday);
    await challenges.moments(new Date(monday.getTime() + 3_600_000));
    const standings = (await api.call<MessagesPage>(ana, 'GET', `/messages/conversations/${group}/messages`)).body.messages.filter((message) => message.challenge?.id === weekly && message.card === 'standings');
    expect(standings).toHaveLength(1);

    // Survival, today: Beka logged a full day, Ana has not; at 19:00 (UTC, no time zone set) only Ana is nudged.
    const survival = await past(group, [ana.id, beka.id], { format: 'survival', startDay: today, endDay: addDays(today, 6), days: 7 });
    await api.call(beka, 'POST', '/nutrition/entries', { day: today, slot: 'lunch', foodId: await food(beka), amount: 300 });
    const evening = new Date(`${today}T19:10:00Z`);
    const before = await api.db.collection('challenges').findOne({ _id: new (await import('mongodb')).ObjectId(survival) });
    expect(before?.['nudged']).toBeUndefined();
    await challenges.moments(evening);
    await challenges.moments(new Date(evening.getTime() + 60_000));
    const after = await api.db.collection('challenges').findOne({ _id: new (await import('mongodb')).ObjectId(survival) });
    expect(after?.['nudged']).toEqual({ [ana.id]: today });
  });
});

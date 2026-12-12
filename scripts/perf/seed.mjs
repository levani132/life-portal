#!/usr/bin/env node
/**
 * LP-357: an account with history, on a LOCAL stack only, for performance measurements.
 *
 * `e2e/store/seed-local.mjs` makes a two-day account, which is too young to show what grows with
 * an account's age. This makes one person (Emma) with months of food, weigh-ins and plan-based
 * workouts (one left open), friends, pages, posts, likes, comments, chats and notifications,
 * all through the API so every snapshot and counter is what the app itself would have written.
 *
 *   # 1. a fresh database, and the API started against it (boot creates the indexes and catalogue):
 *   docker run -d --name lp-mongo-perf -p 27041:27017 mongo:7
 *   MONGODB_URI=mongodb://127.0.0.1:27041/lp-perf JWT_SECRET=$(openssl rand -hex 32) API_PORT=3341 \
 *     SLOW_REQUEST_MS=0 DISABLE_SCHEDULES=true MAIL_PROVIDER=dev WEB_BASE_URL=http://localhost:4200 \
 *     TRUST_PROXY_HOPS=1 node dist/apps/api/main.js
 *   # 2. the data:
 *   LP_API=http://localhost:3341/api LP_MONGO=mongodb://127.0.0.1:27041/lp-perf LP_CREDS=tmp/perf-audit/creds.json \
 *     node scripts/perf/seed.mjs --days 120 --people 24 --posts 6
 *
 * It refuses an API or database that is not on this machine, a database whose name does not start
 * with `lp-perf`, and a database that already has accounts (never drop a database under a running
 * API: its indexes go with it and are only made again at the next boot). The sign-in it made is
 * written to LP_CREDS (never printed).
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { MongoClient, ObjectId } from 'mongodb';

const API = (process.env.LP_API || '').replace(/\/+$/, '');
const MONGO = process.env.LP_MONGO || '';
const CREDS = process.env.LP_CREDS;
const local = (url) => /^(https?|mongodb):\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/.test(url);
const dbName = /^mongodb:\/\/[^/]+\/([^/?]+)/.exec(MONGO)?.[1] ?? '';
if (!local(API) || !local(MONGO) || !CREDS || !dbName.startsWith('lp-perf')) {
  console.error('LP_API and LP_MONGO must be on localhost, the database name must start with lp-perf, and LP_CREDS must name a file.');
  process.exit(2);
}
const arg = (name, fallback) => {
  const at = process.argv.indexOf(`--${name}`);
  return at > 0 ? Number(process.argv[at + 1]) : fallback;
};
const DAYS = arg('days', 120);
const PEOPLE = arg('people', 24);
const POSTS = arg('posts', 6);

const client = new MongoClient(MONGO);
await client.connect();
const db = client.db(dbName);
if (await db.collection('users').countDocuments({}, { limit: 1 })) {
  console.error(`${dbName} already has accounts. Start the API on a fresh database (its boot makes the indexes), then seed.`);
  process.exit(2);
}

let calls = 0;
async function call(who, method, path, body, headers = {}) {
  calls += 1;
  const response = await fetch(API + path, {
    method,
    headers: {
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(who ? { authorization: `Bearer ${who.accessToken}` } : {}),
      ...headers,
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  if (response.status >= 300) throw new Error(`${method} ${path}: ${response.status} ${text.slice(0, 400)}`);
  return text ? JSON.parse(text) : undefined;
}

/** Runs `job` over `items`, a few at a time. */
async function each(items, width, job) {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(width, items.length) }, async () => {
      while (next < items.length) {
        const index = next;
        next += 1;
        await job(items[index], index);
      }
    }),
  );
}

async function signupCode(email) {
  for (let tries = 0; tries < 60; tries += 1) {
    const mail = await db.collection('dev_mail').findOne({ to: email.toLowerCase(), subject: /is your LifePortal code$/ }, { sort: { createdAt: -1 } });
    if (mail) return /^(\d{6})/.exec(String(mail.subject))?.[1] ?? '';
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error(`no sign-up code was emailed to ${email}`);
}

async function account(name, username, bio) {
  const email = `${username}@perf.test`;
  const password = `pw-${randomUUID()}`;
  const from = { 'X-Forwarded-For': `10.${[...randomBytes(3)].join('.')}` };
  await call(null, 'POST', '/auth/register', { email, password, name, adult: true }, from);
  await call(null, 'POST', '/auth/register/confirm', { email, code: await signupCode(email) }, from);
  await db.collection('users').updateOne({ email }, { $set: { cohort: 'internal', emailVerifiedAt: new Date() } });
  const login = await call(null, 'POST', '/auth/login', { email, password }, from);
  const id = JSON.parse(Buffer.from(login.accessToken.split('.')[1], 'base64url').toString()).sub;
  await db.collection('user_settings').updateOne({ userId: id }, { $set: { userId: id, completedSetupSteps: [], setupDismissed: true } }, { upsert: true });
  const who = { id, email, password, name, username, ...login };
  await call(who, 'GET', '/social/me');
  await call(who, 'PUT', '/social/me', { username, displayName: name, bio, discoverable: true });
  return who;
}

const pad = (n) => String(n).padStart(2, '0');
const localDay = (date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const phoneToday = localDay(new Date(Date.now() - 4 * 3600_000));
const daysAgo = (n) => {
  const date = new Date(`${phoneToday}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() - n);
  return date.toISOString().slice(0, 10);
};

const NAMES = ['Lucas Martin', 'Sofia Rossi', 'Noah Becker', 'Mia Jensen', 'Leo Novak', 'Ella Fischer', 'Finn Larsen', 'Nora Weber', 'Elias Meyer', 'Lena Wagner', 'Jonas Schulz', 'Clara Hoffmann', 'Felix Bauer', 'Hanna Koch', 'Oskar Richter', 'Ida Klein', 'Anton Wolf', 'Greta Neumann', 'Emil Schwarz', 'Frida Braun', 'Karl Zimmermann', 'Alma Hartmann', 'Theo Lange', 'Juna Werner', 'Malte Krause', 'Liv Lehmann', 'Paul Schmitt', 'Maja Winter', 'Ben Sommer', 'Lotte Vogel'];
const FOODS = [
  ['Greek yogurt', 97, 9, 4, 5], ['Granola', 471, 10, 64, 20], ['Blueberries', 57, 0.7, 14, 0.3], ['Chicken breast, grilled', 165, 31, 0, 3.6],
  ['Basmati rice, cooked', 121, 3.5, 25, 0.4], ['Broccoli', 35, 2.4, 7, 0.4], ['Almonds', 579, 21, 22, 50], ['Banana', 89, 1.1, 23, 0.3],
  ['Salmon fillet, baked', 206, 22, 0, 13], ['Baby potatoes, boiled', 77, 2, 17, 0.1], ['Oats', 379, 13, 68, 7], ['Whole milk', 61, 3.2, 4.8, 3.3],
  ['Eggs, boiled', 155, 13, 1.1, 11], ['Rye bread', 259, 9, 48, 3.3], ['Butter', 717, 0.9, 0.1, 81], ['Cheddar', 403, 25, 1.3, 33],
  ['Apple', 52, 0.3, 14, 0.2], ['Orange', 47, 0.9, 12, 0.1], ['Tomato', 18, 0.9, 3.9, 0.2], ['Cucumber', 15, 0.7, 3.6, 0.1],
  ['Olive oil', 884, 0, 0, 100], ['Pasta, cooked', 158, 5.8, 31, 0.9], ['Beef mince, cooked', 250, 26, 0, 15], ['Lentils, cooked', 116, 9, 20, 0.4],
  ['Tofu', 144, 17, 3, 9], ['Avocado', 160, 2, 9, 15], ['Peanut butter', 588, 25, 20, 50], ['Dark chocolate', 546, 5, 61, 31],
  ['Cottage cheese', 98, 11, 3.4, 4.3], ['Tuna, canned', 116, 26, 0, 1], ['Sweet potato, baked', 90, 2, 21, 0.2], ['Spinach', 23, 2.9, 3.6, 0.4],
  ['Quinoa, cooked', 120, 4.4, 21, 1.9], ['Hummus', 166, 8, 14, 10], ['Turkey breast', 135, 30, 0, 1], ['Mozzarella', 280, 28, 3.1, 17],
  ['Strawberries', 32, 0.7, 7.7, 0.3], ['Walnuts', 654, 15, 14, 65], ['Honey', 304, 0.3, 82, 0], ['Protein bar', 380, 30, 35, 12],
];

console.log(`Seeding ${dbName}: ${DAYS} days, ${PEOPLE} people, ${POSTS} posts each.`);
const started = Date.now();

// People.
const emma = await account('Emma Clarke', 'emma', 'Lifting, cooking, slowly getting stronger.');
const others = [];
await each(NAMES.slice(0, PEOPLE), 4, async (name, index) => {
  others[index] = await account(name, name.toLowerCase().replace(/[^a-z]+/g, '_'), `Hello from ${name.split(' ')[0]}.`);
});
const friends = others.slice(0, Math.min(12, others.length));
for (const friend of friends) {
  await call(emma, 'PUT', `/social/connections/${friend.id}`, { action: 'request' });
  await call(friend, 'PUT', `/social/connections/${emma.id}`, { action: 'accept' });
}
// A few friendships among the others, so "people you may know" has something to find.
for (let i = 0; i + 3 < others.length; i += 2) {
  await call(others[i], 'PUT', `/social/connections/${others[i + 3].id}`, { action: 'request' });
  await call(others[i + 3], 'PUT', `/social/connections/${others[i].id}`, { action: 'accept' });
}
// Two requests waiting for Emma.
for (const person of others.slice(12, 14)) await call(person, 'PUT', `/social/connections/${emma.id}`, { action: 'request' });
await db.collection('entitlements').updateOne({ userId: emma.id }, { $set: { userId: emma.id, trialStartedOn: daysAgo(40), trialUntil: daysAgo(33), trialOffers: 0 } }, { upsert: true });
await call(emma, 'PUT', '/portal', { selectedModules: ['nutrition', 'training'], moduleVisibility: { nutrition: 'friends', training: 'friends' } });
await call(emma, 'PUT', '/training/profile', { shareWorkouts: true, shareRecords: true, shareLevel: true });
console.log(`- people: ${1 + others.length} accounts, ${friends.length} friends`);

// Food: a catalogue of own foods, then every day of the history.
await call(emma, 'PUT', '/nutrition/profile', { sex: 'female', heightCm: 168, birthDate: '1996-04-12', goal: 'maintain', shareMeals: true });
const foods = [];
for (const [name, energyKcal, protein, carb, fat] of FOODS) {
  foods.push(
    await call(emma, 'POST', '/nutrition/foods', {
      name, unit: 'g', servingSize: 100, entryMode: 'per_100', energyKcal,
      proteinMg: Math.round(protein * 1000), carbMg: Math.round(carb * 1000), fatMg: Math.round(fat * 1000),
    }),
  );
}
const SLOTS = [['breakfast', 3], ['lunch', 3], ['snack', 1], ['dinner', 2]];
const entries = [];
for (let n = DAYS - 1; n >= 0; n -= 1) {
  let pick = n * 7;
  for (const [slot, count] of SLOTS) {
    // Today has no dinner yet.
    if (n === 0 && slot === 'dinner') continue;
    for (let i = 0; i < count; i += 1, pick += 3) entries.push({ day: daysAgo(n), slot, foodId: foods[pick % foods.length].id, amount: 60 + ((pick * 37) % 180) });
  }
}
await each(entries, 6, (entry) => call(emma, 'POST', '/nutrition/entries', entry));
for (let n = DAYS - 1, grams = 66_500; n >= 0; n -= 2, grams -= 25) await call(emma, 'PUT', `/nutrition/weigh-ins?today=${phoneToday}`, { day: daysAgo(n), weightGrams: grams });
console.log(`- food: ${foods.length} foods, ${entries.length} entries, ${Math.ceil(DAYS / 2)} weigh-ins`);

// Training: own lifts, a three-day plan, and a workout from it every other day.
const lift = (name, muscle) => call(emma, 'POST', '/training/exercises', { name, primaryMuscles: [muscle], equipmentType: 'barbell', measure: 'weight_reps' });
const lifts = [
  await lift('Back squat', 'quadriceps'), await lift('Bench press', 'chest'), await lift('Barbell row', 'lats'), await lift('Deadlift', 'hamstrings'),
  await lift('Overhead press', 'shoulders'), await lift('Romanian deadlift', 'hamstrings'), await lift('Front squat', 'quadriceps'), await lift('Incline bench press', 'chest'),
];
const target = (kg) => [{ type: 'warmup', reps: 10, weightGrams: Math.round(kg * 500) }, ...[0, 1, 2].map(() => ({ type: 'working', reps: 8, weightGrams: kg * 1000 }))];
const planDay = (name, picks) => ({ name, exercises: picks.map(([index, kg]) => ({ exerciseId: lifts[index].id, restSeconds: 120, targets: target(kg) })) });
const plan = await call(emma, 'POST', '/training/plans', {
  requestId: randomUUID(),
  name: 'Three-day strength',
  workouts: [
    planDay('Day A', [[0, 60], [1, 40], [2, 40], [4, 25], [5, 50]]),
    planDay('Day B', [[3, 80], [7, 35], [2, 42.5], [6, 45], [4, 27.5]]),
    planDay('Day C', [[0, 62.5], [1, 42.5], [5, 55], [7, 37.5], [2, 45]]),
  ],
});
const planDays = plan.workouts ?? [];
if (planDays.length !== 3) throw new Error('the plan did not come back with its three workouts');
let workouts = 0;
let live;
// The API refuses a workout start more than 14 days old (spec 034), so a past workout is started,
// logged and finished "now" through the API and then moved back in time in the database: every
// snapshot is still the server's own, only the clock fields change.
for (let n = DAYS - 1 - ((DAYS - 1) % 2), turn = 0; n >= 0; n -= 2, turn += 1) {
  const open = n === 0;
  const startedAt = open ? new Date(Date.now() - 38 * 60_000) : new Date(`${daysAgo(n)}T15:00:00Z`);
  const session = await call(emma, 'POST', '/training/sessions', {
    requestId: randomUUID(), day: phoneToday, planId: plan.id, planWorkoutId: planDays[turn % 3].id,
    ...(open ? { startedAt: startedAt.toISOString() } : {}),
  });
  const detail = await call(emma, 'GET', `/training/sessions/${session.id}`);
  const rows = detail.exercises ?? session.exercises ?? [];
  if (!rows.length) throw new Error('the workout did not come back with its planned exercises');
  for (const [index, row] of rows.entries()) {
    // The open workout is part-way through: the last two lifts are untouched.
    if (open && index >= 3) break;
    const sets = open && index === 2 ? 1 : 3;
    for (let set = 0; set < sets; set += 1) {
      await call(emma, 'POST', `/training/sessions/${session.id}/exercises/${row.id}/sets`, { requestId: randomUUID(), reps: set === 2 ? 6 : 8, weightGrams: (40 + ((turn + index * 5) % 40)) * 1000 });
    }
  }
  if (open) live = session;
  else {
    await call(emma, 'POST', `/training/sessions/${session.id}/finish`, {});
    const endedAt = new Date(startedAt.getTime() + 62 * 60_000);
    await db.collection('workout_sessions').updateOne({ _id: new ObjectId(session.id) }, { $set: { day: daysAgo(n), startedAt, endedAt, createdAt: startedAt, updatedAt: endedAt } });
    await db.collection('workout_exercises').updateMany({ sessionId: session.id }, { $set: { createdAt: startedAt, updatedAt: endedAt } });
    const logged = await db.collection('workout_sets').find({ sessionId: session.id }, { projection: { _id: 1 } }).sort({ createdAt: 1 }).toArray();
    if (logged.length) {
      await db.collection('workout_sets').bulkWrite(
        logged.map((row, index) => {
          const at = new Date(startedAt.getTime() + (index + 1) * 4 * 60_000);
          return { updateOne: { filter: { _id: row._id }, update: { $set: { loggedAt: at, createdAt: at, updatedAt: at } } } };
        }),
      );
    }
  }
  workouts += 1;
}
console.log(`- training: ${lifts.length} lifts, a plan, ${workouts} workouts (one open)`);

// Social: everyone posts; friends like and comment on Emma's; pages post and are followed.
const posts = { emma: [], others: [] };
const publish = async (who, title, caption, hoursAgo, headers = {}) => {
  const made = await call(who, 'POST', '/posts', { requestId: randomUUID(), title, caption, audience: 'public' }, headers);
  const when = new Date(Date.now() - hoursAgo * 3600_000);
  await db.collection('food_posts').updateOne({ _id: (await db.collection('food_posts').findOne({ title, userId: made.author?.id ?? made.userId ?? who.id }, { sort: { createdAt: -1 } }))?._id }, { $set: { createdAt: when, updatedAt: when } });
  return made;
};
for (let i = 0; i < 8; i += 1) posts.emma.push(await publish(emma, `Week ${8 - i} check-in`, `Session ${i + 1} of the block done. Squat moved well, bench was a grind. Onwards.`, 6 + i * 40));
await each(others, 4, async (person, index) => {
  for (let i = 0; i < POSTS; i += 1) posts.others.push(await publish(person, `${person.name.split(' ')[0]}'s day ${i + 1}`, `A short note about training and food, number ${i + 1} from ${person.name.split(' ')[0]}.`, 2 + index * 3 + i * 26));
});
await each(friends, 4, async (friend, index) => {
  for (const [at, post] of posts.emma.entries()) {
    await call(friend, 'PUT', `/posts/${post.id}/like`);
    if ((at + index) % 3 === 0) await call(friend, 'POST', `/posts/${post.id}/comments`, { requestId: randomUUID(), text: `Nice work on week ${8 - at}, keep it up!` });
  }
});
await each(posts.others.slice(0, 40), 6, (post) => call(emma, 'PUT', `/posts/${post.id}/like`));
const pages = [];
for (const [name, username] of [['Morning Runners', 'morning_runners'], ['Simple Meal Prep', 'simple_meal_prep'], ['Barbell Basics', 'barbell_basics']]) {
  const page = await call(others[0], 'POST', '/pages', { name, username, bio: `${name}: tips every week.` });
  pages.push(page);
  for (let i = 0; i < POSTS; i += 1) await publish(others[0], `${name} tip ${i + 1}`, `Tip number ${i + 1} from ${name}.`, 5 + i * 30, { 'x-lp-act-as': page.id });
}
for (const page of pages.slice(0, 2)) await call(emma, 'PUT', `/follows/${page.id}`);
for (const person of others.slice(1, 9)) for (const page of pages) await call(person, 'PUT', `/follows/${page.id}`);
console.log(`- social: ${posts.emma.length + posts.others.length + pages.length * POSTS} posts, ${pages.length} pages`);

// Chats: eight friends, twenty messages each.
const chats = [];
// One chat at a time, each moved back in time afterwards: a person may send 30 messages a minute.
for (const [index, friend] of friends.slice(0, 8).entries()) {
  const chat = await call(emma, 'POST', '/messages/conversations', { userId: friend.id });
  chats.push(chat);
  for (let i = 0; i < 20; i += 1) await call(i % 2 ? emma : friend, 'POST', `/messages/conversations/${chat.id}/messages`, { requestId: randomUUID(), text: i % 2 ? `Sounds good, see you then (${i}).` : `Training tomorrow at 8? (${i})` });
  await db.collection('messages').updateMany({ conversationId: chat.id }, [{ $set: { createdAt: { $subtract: ['$createdAt', (index + 1) * 3 * 3600_000] } } }]);
}
await call(emma, 'POST', '/badges/check', {}).catch(() => undefined);
console.log(`- chats: ${chats.length}, ${chats.length * 20} messages`);

writeFileSync(
  CREDS,
  JSON.stringify(
    {
      api: API, email: emma.email, password: emma.password, emmaId: emma.id,
      postId: posts.emma[0].id, otherPostId: posts.others[0].id, liveSessionId: live?.id, planId: plan.id, planWorkoutId: planDays[1].id,
      friendId: friends[0].id, friendEmail: friends[0].email, friendPassword: friends[0].password, strangerId: others[others.length - 1].id,
      chatId: chats[0]?.id, pageId: pages[0].id, foodId: foods[3].id, liftId: lifts[0].id, phoneToday,
    },
    null,
    2,
  ),
  { mode: 0o600 },
);
console.log(`Seeded in ${Math.round((Date.now() - started) / 1000)} s with ${calls} API calls. Phone day ${phoneToday}. Sign-in written to LP_CREDS.`);
await client.close();

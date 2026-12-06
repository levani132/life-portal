/**
 * LP-45: visits to the public pages and the sign-up funnel, through the real API and Mongo. The
 * counters hold a day, a metric, a bounded key and a count: never an address, a browser, a
 * referring address or an account.
 */
import type { UsageReport } from '@life-portal/shared-types';
import { CONFIG } from '../apps/api/src/config/configuration';
import { usageDay } from '../apps/api/src/usage/usage.module';
import { startApi, type TestApi } from './harness';

let api: TestApi;
beforeAll(async () => {
  api = await startApi();
});
afterAll(() => api?.close());

const BROWSER = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile Safari/604.1';
const visit = (body: unknown, userAgent = BROWSER) =>
  fetch(`${api.url}/public/visit`, { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': userAgent }, body: JSON.stringify(body) });
const settle = () => new Promise((resolve) => setTimeout(resolve, 200));

it('counts public-page visits and where they came from, ignores bots and anything else, and stores no person', async () => {
  expect((await visit({ page: 'home', from: 'www.google.com', landing: true })).status).toBe(204);
  expect((await visit({ page: 'register' })).status).toBe(204);
  expect((await visit({ page: 'pricing', from: 'l.instagram.com', landing: true })).status).toBe(204);
  // A crawler, a page that is not public, and a made-up key change nothing.
  expect((await visit({ page: 'home', landing: true }, 'Googlebot/2.1 (+http://www.google.com/bot.html)')).status).toBe(204);
  expect((await visit({ page: 'nutrition' })).status).toBe(400);
  expect((await visit({ page: 'home', from: 'x'.repeat(300) })).status).toBe(400);
  await settle();
  const rows = await api.db.collection('site_counts_daily').find().toArray();
  const day = usageDay();
  const of = (metric: string, key: string) => rows.find((row) => row['metric'] === metric && row['key'] === key)?.['count'];
  expect(of('visit', 'home')).toBe(1);
  expect(of('visit', 'register')).toBe(1);
  expect(of('source', 'search')).toBe(1);
  expect(of('source', 'social')).toBe(1);
  expect(of('source', 'direct')).toBeUndefined();
  for (const row of rows) {
    expect(Object.keys(row).sort()).toEqual(['_id', 'count', 'day', 'expiresAt', 'key', 'metric']);
    expect(row['day']).toBe(day);
  }
  expect(JSON.stringify(rows)).not.toMatch(/google|instagram|iPhone|Mozilla/);
});

it('counts sign-up codes sent, and the developer sees visits and the funnel in Numbers', async () => {
  const developer = await api.account('developer');
  await api.account('someone');
  await settle();
  const config = api.app.get<{ developerUserId?: string }>(CONFIG);
  config.developerUserId = developer.id;
  try {
    const report = (await api.call<UsageReport>(developer, 'GET', `/usage?range=7&today=${usageDay()}`)).body;
    expect(report.visits).toMatchObject({ total: 3, byPage: { home: 1, register: 1, pricing: 1 }, bySource: { search: 1, social: 1 } });
    expect(report.signupFunnel).toMatchObject({ registerVisits: 1, codesSent: 2, accounts: 2 });
  } finally {
    config.developerUserId = undefined;
  }
});

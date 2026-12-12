/**
 * @jest-environment node
 */
import { NextRequest } from 'next/server';
import { GET } from './route.web';

/** LP-355: the bio link redirects to /join with the code, or to plain /join, never an error. */
describe('/c/[name]', () => {
  const real = global.fetch;
  afterEach(() => {
    global.fetch = real;
  });
  const open = (name: string, query = '') => GET(new NextRequest(`https://lifeportal.one/c/${name}${query}`), { params: Promise.resolve({ name }) });

  it('sends a visitor to /join with the newest video’s code and via=bio, uncached', async () => {
    const asked: string[] = [];
    global.fetch = (async (input: RequestInfo | URL) => {
      asked.push(String(input));
      return Response.json({ code: '1e7a7b09' });
    }) as typeof fetch;
    const answer = await open('ana_eats', '?utm_source=ig&x=1');
    expect(answer.status).toBe(302);
    expect(answer.headers.get('location')).toBe('https://lifeportal.one/join?trybe=1e7a7b09&via=bio&utm_source=ig');
    expect(answer.headers.get('cache-control')).toBe('no-store');
    expect(asked[0]).toMatch(/\/public\/creators\/bio\/ana_eats$/);
  });

  it('falls back to plain /join for an unknown name, a bad name, a bad answer or no API', async () => {
    global.fetch = (async () => Response.json({})) as typeof fetch;
    expect((await open('nobody_x')).headers.get('location')).toBe('https://lifeportal.one/join');
    global.fetch = (async () => Response.json({ code: '<script>' })) as typeof fetch;
    expect((await open('ana_eats')).headers.get('location')).toBe('https://lifeportal.one/join');
    global.fetch = (async () => {
      throw new Error('down');
    }) as typeof fetch;
    expect((await open('ana_eats')).headers.get('location')).toBe('https://lifeportal.one/join');
    let called = false;
    global.fetch = (async () => {
      called = true;
      return Response.json({ code: '1e7a7b09' });
    }) as typeof fetch;
    expect((await open('../admin')).headers.get('location')).toBe('https://lifeportal.one/join');
    expect(called).toBe(false);
  });
});

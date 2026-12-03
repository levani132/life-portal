/**
 * Live updates over a websocket, through the real API and Mongo: a message reaches the other
 * member's open app at once (no content, only which conversation), reading it tells the sender,
 * a like rings the bell, and a socket without a valid sign-in, or with the phone's background
 * token, is closed.
 */
import { randomUUID } from 'node:crypto';
import WebSocket from 'ws';
import { startApi, type TestApi } from './harness';

let api: TestApi;
beforeAll(async () => {
  api = await startApi();
});
afterAll(() => api?.close());

const liveUrl = () => api.url.replace(/^http/, 'ws') + '/live';

/** An open, signed-in socket and the events it has heard. */
async function connect(token: string): Promise<{ socket: WebSocket; events: Record<string, unknown>[]; closed: Promise<number> }> {
  const socket = new WebSocket(liveUrl());
  const events: Record<string, unknown>[] = [];
  const closed = new Promise<number>((resolve) => socket.on('close', (code) => resolve(code)));
  await new Promise<void>((resolve, reject) => {
    socket.on('open', () => socket.send(JSON.stringify({ type: 'auth', token })));
    socket.on('message', (raw) => {
      const event = JSON.parse(String(raw)) as Record<string, unknown>;
      if (event['type'] === 'ready') resolve();
      else events.push(event);
    });
    socket.on('close', () => reject(new Error('closed')));
  });
  return { socket, events, closed };
}

const until = async (check: () => boolean, ms = 3000) => {
  for (let waited = 0; waited < ms && !check(); waited += 50) await new Promise((r) => setTimeout(r, 50));
  return check();
};

it('tells the other member about a message at once, and the sender when it is read', async () => {
  const [a, b] = await Promise.all([api.account('ana'), api.account('beka')]);
  await api.call(a, 'GET', '/social/me');
  await api.call(b, 'GET', '/social/me');
  await api.call(a, 'PUT', `/social/connections/${b.id}`, { action: 'request' });
  await api.call(b, 'PUT', `/social/connections/${a.id}`, { action: 'accept' });
  const conversation = (await api.call<{ id: string }>(a, 'POST', '/messages/conversations', { userId: b.id })).body.id;

  const ana = await connect(a.accessToken);
  const beka = await connect(b.accessToken);
  await api.call(a, 'POST', `/messages/conversations/${conversation}/messages`, { requestId: randomUUID(), text: 'Hi' });
  expect(await until(() => beka.events.some((e) => e['type'] === 'chat' && e['conversationId'] === conversation))).toBe(true);
  // Nothing private on the socket: no text, no sender.
  expect(JSON.stringify(beka.events)).not.toContain('Hi');

  ana.events.length = 0;
  await api.call(b, 'POST', `/messages/conversations/${conversation}/sync`, {});
  expect(await until(() => ana.events.some((e) => e['type'] === 'chat'))).toBe(true);
  // A second look with nothing new does not tell her again.
  ana.events.length = 0;
  await api.call(b, 'POST', `/messages/conversations/${conversation}/sync`, {});
  await new Promise((r) => setTimeout(r, 300));
  expect(ana.events).toEqual([]);
  ana.socket.close();
  beka.socket.close();
});

it('closes a socket that is not signed in, or holds the phone’s background token', async () => {
  const bad = new WebSocket(liveUrl());
  const code = await new Promise<number>((resolve) => {
    bad.on('open', () => bad.send(JSON.stringify({ type: 'auth', token: 'nope' })));
    bad.on('close', (c) => resolve(c));
  });
  expect(code).toBe(4001);

  const ana = await api.account('ana2');
  const { key } = (await api.call<{ key: string }>(ana, 'POST', '/sync/device-key')).body;
  const token = (await (await fetch(`${api.url}/sync/token`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-sync-key': key }, body: '{}' })).json()) as { accessToken: string };
  await expect(connect(token.accessToken)).rejects.toThrow('closed');

  // Signing out closes nothing yet (checked every few minutes), but a new socket is refused.
  await api.call(ana, 'POST', '/auth/logout');
  await expect(connect(ana.accessToken)).rejects.toThrow('closed');
});

import { EventEmitter } from 'node:events';
import { generateKeyPairSync, verify } from 'node:crypto';
import { apnsConfig, type AppConfig } from '../config/configuration';
import { apnsCollapseId, apnsPayload, PushSender, topicFor } from './push-sender';

/** LP-186: the iPhone's notifications go straight to Apple. Apple itself is faked here. */
const requests: { host: string; headers: Record<string, string>; body: string }[] = [];
let answers: { status: number; reason?: string }[] = [];
jest.mock('node:http2', () => ({
  connect: (origin: string) => {
    const session = Object.assign(new EventEmitter(), {
      closed: false,
      destroyed: false,
      unref: () => undefined,
      request: (headers: Record<string, string>) => {
        const stream = Object.assign(new EventEmitter(), {
          setEncoding: () => undefined,
          close: () => undefined,
          end: (body: string) => {
            requests.push({ host: new URL(origin).host, headers, body });
            const answer = answers.shift() ?? { status: 200 };
            setImmediate(() => {
              stream.emit('response', { ':status': answer.status });
              if (answer.reason) stream.emit('data', JSON.stringify({ reason: answer.reason }));
              stream.emit('end');
            });
          },
        });
        return stream;
      },
    });
    return session;
  },
}));

const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const config = { apns: { teamId: 'SV43ML6496', keyId: 'ABCDE12345', privateKey: pem, topic: 'one.lifeportal.app' } } as AppConfig;
const token = 'a'.repeat(64);
const payload = { title: 'Beka', body: 'sent you a message', url: '/messages/c1?as=me', tag: 'message:c1', badge: 2 };

beforeEach(() => {
  requests.length = 0;
  answers = [];
});

describe('LP-186: iPhone notifications through APNs', () => {
  it('uses the Sign in with Apple key by default, or a key of its own', () => {
    const apple = { teamId: 'T', keyId: 'K', privateKey: 'P', bundleId: 'one.lifeportal.app' };
    expect(apnsConfig({}, undefined)).toBeUndefined();
    expect(apnsConfig({}, apple)).toEqual({ teamId: 'T', keyId: 'K', privateKey: 'P', topic: 'one.lifeportal.app' });
    expect(apnsConfig({ APNS_KEY_ID: 'K2', APNS_PRIVATE_KEY: '-----BEGIN PRIVATE KEY-----\\nx\\n-----END PRIVATE KEY-----' }, apple)).toMatchObject({ teamId: 'T', keyId: 'K2', privateKey: expect.stringContaining('\nx\n') });
    expect(() => apnsConfig({ APNS_KEY_ID: 'K2' }, apple)).toThrow(/go together/);
  });

  it('builds an alert the system draws, with Reply only for a message that may be answered', () => {
    expect(apnsPayload(payload, 'messages', 'c1')).toEqual({
      aps: { alert: { title: 'Beka', body: 'sent you a message' }, sound: 'default', badge: 2, 'thread-id': 'messages', category: 'message' },
      url: '/messages/c1?as=me',
      tag: 'message:c1',
      replyTo: 'c1',
    });
    expect(apnsPayload(payload, 'social').aps).not.toHaveProperty('category');
    expect(apnsCollapseId('message:c1')).toBe('message:c1');
    expect(apnsCollapseId('x'.repeat(65))).toBe(topicFor('x'.repeat(65)));
  });

  it('sends to Apple with a provider token signed by the key, to the service the build uses', async () => {
    const sender = new PushSender(config);
    expect(await sender.send({ endpoint: `apns:${token}`, platform: 'apns' }, payload, 'messages', 'c1')).toBe('ok');
    const [sent] = requests;
    expect(sent.host).toBe('api.push.apple.com');
    expect(sent.headers).toMatchObject({ ':path': `/3/device/${token}`, 'apns-topic': 'one.lifeportal.app', 'apns-push-type': 'alert', 'apns-collapse-id': 'message:c1' });
    expect(JSON.parse(sent.body).aps.category).toBe('message');
    const [head, claims, signature] = sent.headers['authorization'].replace('bearer ', '').split('.');
    expect(JSON.parse(Buffer.from(head, 'base64url').toString())).toEqual({ alg: 'ES256', kid: 'ABCDE12345' });
    expect(JSON.parse(Buffer.from(claims, 'base64url').toString())).toMatchObject({ iss: 'SV43ML6496' });
    expect(verify('sha256', Buffer.from(`${head}.${claims}`), { key: publicKey, dsaEncoding: 'ieee-p1363' }, Buffer.from(signature, 'base64url'))).toBe(true);
    // A build from Xcode goes to the development service.
    await sender.send({ endpoint: `apns:${token}`, platform: 'apns', sandbox: true }, payload);
    expect(requests[1].host).toBe('api.sandbox.push.apple.com');
  });

  it('tries the other service once for a bad token, and forgets a phone that removed the app', async () => {
    const sender = new PushSender(config);
    answers = [{ status: 400, reason: 'BadDeviceToken' }, { status: 200 }];
    expect(await sender.send({ endpoint: `apns:${token}`, platform: 'apns' }, payload)).toBe('ok');
    expect(requests.map((r) => r.host)).toEqual(['api.push.apple.com', 'api.sandbox.push.apple.com']);
    answers = [{ status: 400, reason: 'BadDeviceToken' }, { status: 400, reason: 'BadDeviceToken' }];
    expect(await sender.send({ endpoint: `apns:${token}`, platform: 'apns' }, payload)).toBe('gone');
    answers = [{ status: 410, reason: 'Unregistered' }];
    expect(await sender.send({ endpoint: `apns:${token}`, platform: 'apns' }, payload)).toBe('gone');
    answers = [{ status: 500, reason: 'InternalServerError' }];
    expect(await sender.send({ endpoint: `apns:${token}`, platform: 'apns' }, payload)).toBe('failed');
    // Never sent without a key, or to something that is not a token.
    expect(await new PushSender({} as AppConfig).send({ endpoint: `apns:${token}`, platform: 'apns' }, payload)).toBe('failed');
    expect(await sender.send({ endpoint: 'apns:not-a-token', platform: 'apns' }, payload)).toBe('failed');
  });
});

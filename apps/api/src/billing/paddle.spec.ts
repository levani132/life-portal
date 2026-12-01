import { createHmac } from 'node:crypto';
import { verifyPaddleSignature } from './paddle';

const secret = 'pdl_ntfset_test';
const body = Buffer.from('{"event_type":"subscription.created","data":{"id":"sub_01"}}');
const sign = (ts: number, raw = body) => `ts=${ts};h1=${createHmac('sha256', secret).update(`${ts}:`).update(raw).digest('hex')}`;

describe('Paddle webhook signatures', () => {
  const now = 1_800_000_000;
  it('accepts a body signed with the secret, within five minutes', () => {
    expect(verifyPaddleSignature(body, sign(now - 10), secret, now)).toBe(true);
  });
  it('refuses another body, another secret, an old signature, or nonsense', () => {
    expect(verifyPaddleSignature(Buffer.from('{"event_type":"x"}'), sign(now), secret, now)).toBe(false);
    expect(verifyPaddleSignature(body, sign(now), 'other', now)).toBe(false);
    expect(verifyPaddleSignature(body, sign(now - 301), secret, now)).toBe(false);
    expect(verifyPaddleSignature(body, 'ts=abc;h1=zz', secret, now)).toBe(false);
    expect(verifyPaddleSignature(body, '', secret, now)).toBe(false);
  });
});

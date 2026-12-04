import { outboxMayCall } from './outbox-sync';

describe('what the phone’s background token may call', () => {
  it('writes Training, Food and Social, never reads or anything else', () => {
    expect(outboxMayCall('POST', '/api/training/sessions')).toBe(true);
    expect(outboxMayCall('PUT', '/api/nutrition/weigh-ins')).toBe(true);
    expect(outboxMayCall('GET', '/api/training/sessions/current')).toBe(false);
    expect(outboxMayCall('POST', '/api/loans')).toBe(false);
    expect(outboxMayCall('POST', '/api/training/live-workout/x')).toBe(false);
  });

  it('LP-134: sends a reply to a conversation, and nothing else in Messages', () => {
    const conversation = '0123456789abcdef01234567';
    expect(outboxMayCall('POST', `/api/messages/conversations/${conversation}/messages`)).toBe(true);
    expect(outboxMayCall('GET', `/api/messages/conversations/${conversation}/messages`)).toBe(false);
    expect(outboxMayCall('POST', `/api/messages/conversations/${conversation}/sync`)).toBe(false);
    expect(outboxMayCall('POST', `/api/messages/conversations/${conversation}/messages/${conversation}/forward`)).toBe(false);
    expect(outboxMayCall('POST', '/api/messages/conversations')).toBe(false);
    expect(outboxMayCall('DELETE', `/api/messages/conversations/${conversation}/messages`)).toBe(false);
  });
});

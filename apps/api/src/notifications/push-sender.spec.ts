import { fcmConfig } from '../config/configuration';
import { notificationChannel } from './notifications.service';
import { fcmMessage, topicFor } from './push-sender';

describe('LP-134: Android notifications through Firebase', () => {
  it('reads the service account JSON, or nothing when unset', () => {
    expect(fcmConfig({})).toBeUndefined();
    const json = JSON.stringify({ project_id: 'lp', client_email: 'push@lp.iam.gserviceaccount.com', private_key: '-----BEGIN PRIVATE KEY-----\nx\n-----END PRIVATE KEY-----\n' });
    expect(fcmConfig({ FCM_SERVICE_ACCOUNT_JSON: json })).toMatchObject({ projectId: 'lp', clientEmail: 'push@lp.iam.gserviceaccount.com' });
    expect(() => fcmConfig({ FCM_SERVICE_ACCOUNT_JSON: '{nope' })).toThrow(/service account JSON/);
    expect(() => fcmConfig({ FCM_SERVICE_ACCOUNT_JSON: '{"project_id":"lp"}' })).toThrow(/private_key/);
  });

  it('sends data only, so the app draws it, at high priority for a day', () => {
    const message = fcmMessage('tok', { title: 'Ana', body: 'liked your post', url: '/posts/1?as=me', tag: 'postLike:1', badge: 3 }, 'social');
    expect(message.message).toEqual({
      token: 'tok',
      data: { title: 'Ana', body: 'liked your post', url: '/posts/1?as=me', tag: 'postLike:1', channel: 'social', badge: '3' },
      android: { priority: 'high', ttl: '86400s', collapse_key: topicFor('postLike:1') },
    });
    // Firebase data values must all be strings.
    expect(Object.values(message.message.data).every((value) => typeof value === 'string')).toBe(true);
  });

  it('names the conversation a message notification can answer', () => {
    const payload = { title: 'Beka', body: 'sent you a message', url: '/messages/c1?as=me', tag: 'message:c1' };
    expect(fcmMessage('tok', payload, 'messages', 'c1').message.data).toMatchObject({ channel: 'messages', replyTo: 'c1' });
    expect(fcmMessage('tok', payload, 'messages').message.data).not.toHaveProperty('replyTo');
  });

  it('puts each type in its channel', () => {
    expect(notificationChannel('message')).toBe('messages');
    expect(notificationChannel('postLike')).toBe('social');
    expect(notificationChannel('friendRequest')).toBe('social');
    expect(notificationChannel('restOver')).toBe('reminders');
    expect(notificationChannel('aiUsage')).toBe('reminders');
    expect(notificationChannel('badgeEarned')).toBe('training');
    expect(notificationChannel('tournamentResultsReady')).toBe('training');
  });
});

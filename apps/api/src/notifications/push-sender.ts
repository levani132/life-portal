import { createHash } from 'node:crypto';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { JWT } from 'google-auth-library';
import webpush, { WebPushError } from 'web-push';
import type { PushPayload } from '@life-portal/shared-types';
import { CONFIG, type AppConfig } from '../config/configuration';

/**
 * A device: a browser's Web Push subscription, or (LP-134) the Android app's Firebase token,
 * stored as `endpoint: "fcm:<token>"` so devices stay one collection with one unique address.
 */
export interface PushTarget {
  endpoint: string;
  keys?: { p256dh: string; auth: string };
  platform?: 'fcm';
}
export const FCM_PREFIX = 'fcm:';
export type SendResult = 'ok' | 'gone' | 'failed';

/** Per-device limit. Sending is never awaited by the user's request, but it must still end. */
const TIMEOUT_MS = 5_000;
/** A social notification older than a day is not worth delivering. */
const TTL_SECONDS = 24 * 60 * 60;

/**
 * The only file that knows about `web-push` (research R1), so replacing it touches nothing
 * else. Encryption and VAPID signing happen inside the library.
 */
@Injectable()
export class PushSender {
  private readonly logger = new Logger(PushSender.name);
  private fcmAuth?: JWT;
  constructor(@Inject(CONFIG) private readonly config: AppConfig) {}

  /** Anything can be sent: Web Push, the Android app, or both. */
  get configured(): boolean {
    return !!this.config.push || !!this.config.fcm;
  }
  /** LP-134: the Android app can receive notifications. */
  get nativeConfigured(): boolean {
    return !!this.config.fcm;
  }
  get publicKey(): string | undefined {
    return this.config.push?.publicKey;
  }

  /** `replyTo`: the conversation a message notification may answer inline (Android). */
  async send(target: PushTarget, payload: PushPayload, channel = 'social', replyTo?: string): Promise<SendResult> {
    if (target.platform === 'fcm') return this.sendFcm(target.endpoint.slice(FCM_PREFIX.length), payload, channel, replyTo);
    const push = this.config.push;
    if (!push || !target.keys) return 'failed';
    let timer: NodeJS.Timeout | undefined;
    try {
      // `timeout` below is a socket idle timeout; the race is the hard limit on the whole send.
      const deadline = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), TIMEOUT_MS);
      });
      await Promise.race([deadline, webpush.sendNotification({ endpoint: target.endpoint, keys: target.keys }, JSON.stringify(payload), {
        vapidDetails: {
          subject: push.subject,
          publicKey: push.publicKey,
          privateKey: push.privateKey,
        },
        TTL: TTL_SECONDS,
        timeout: TIMEOUT_MS,
        urgency: 'normal',
        // Lets the push service replace an undelivered older message with the same key.
        topic: topicFor(payload.tag),
      })]);
      return 'ok';
    } catch (error) {
      if (error instanceof WebPushError && [404, 410].includes(error.statusCode))
        return 'gone';
      // Never log the endpoint: it is a capability URL for that device.
      this.logger.warn(
        `Push delivery failed (${error instanceof WebPushError ? error.statusCode : 'network'})`,
      );
      return 'failed';
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * LP-196: takes a notification back from an Android phone (data only: the app removes the one
   * with this tag). Never sent to a browser: Web Push must show something for every push, so a
   * browser keeps what it showed; its Activity no longer lists what was undone.
   */
  async retract(target: PushTarget, tag: string): Promise<SendResult> {
    if (target.platform !== 'fcm') return 'ok';
    return this.postFcm({ message: { token: target.endpoint.slice(FCM_PREFIX.length), data: { retract: tag }, android: { priority: 'high', ttl: `${TTL_SECONDS}s` } } });
  }

  private async sendFcm(token: string, payload: PushPayload, channel: string, replyTo?: string): Promise<SendResult> {
    if (!token) return 'failed';
    return this.postFcm(fcmMessage(token, payload, channel, replyTo));
  }

  private async postFcm(message: unknown): Promise<SendResult> {
    const fcm = this.config.fcm;
    if (!fcm) return 'failed';
    this.fcmAuth ??= new JWT({ email: fcm.clientEmail, key: fcm.privateKey, scopes: ['https://www.googleapis.com/auth/firebase.messaging'] });
    try {
      const { token: access } = await this.fcmAuth.getAccessToken();
      if (!access) return 'failed';
      const response = await fetch(`https://fcm.googleapis.com/v1/projects/${encodeURIComponent(fcm.projectId)}/messages:send`, {
        method: 'POST',
        headers: { authorization: `Bearer ${access}`, 'content-type': 'application/json' },
        body: JSON.stringify(message),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.ok) return 'ok';
      const detail = await response.text().catch(() => '');
      // The app was removed or the token replaced: forget the device.
      if (response.status === 404 || /UNREGISTERED|registration-token-not-registered/.test(detail)) return 'gone';
      if (response.status === 400 && /INVALID_ARGUMENT/.test(detail) && /token/i.test(detail)) return 'gone';
      // Never log the token: it addresses that phone.
      this.logger.warn(`FCM delivery failed (${response.status})`);
      return 'failed';
    } catch {
      this.logger.warn('FCM delivery failed (network)');
      return 'failed';
    }
  }
}

/**
 * LP-134: one Firebase message, data only, so the app draws the notification itself (channel,
 * tag, tap) whether it is open or not. High priority, a day to live, like Web Push.
 */
export function fcmMessage(token: string, payload: PushPayload, channel: string, replyTo?: string) {
  return {
    message: {
      token,
      data: {
        title: payload.title,
        body: payload.body,
        url: payload.url,
        tag: payload.tag,
        channel,
        badge: String(payload.badge ?? 0),
        ...(replyTo ? { replyTo } : {}),
      },
      android: { priority: 'high', ttl: `${TTL_SECONDS}s`, collapse_key: topicFor(payload.tag) },
    },
  };
}

/** A Topic header is at most 32 URL-safe base64 characters. */
export function topicFor(tag: string): string {
  return createHash('sha256').update(tag).digest('base64url').slice(0, 32);
}

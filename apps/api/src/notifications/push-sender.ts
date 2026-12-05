import { createHash, createPrivateKey, sign, type KeyObject } from 'node:crypto';
import { connect, type ClientHttp2Session } from 'node:http2';
import { Inject, Injectable, Logger } from '@nestjs/common';
import { JWT } from 'google-auth-library';
import webpush, { WebPushError } from 'web-push';
import type { PushPayload } from '@life-portal/shared-types';
import { CONFIG, type AppConfig } from '../config/configuration';

/**
 * A device: a browser's Web Push subscription, (LP-134) the Android app's Firebase token stored as
 * `endpoint: "fcm:<token>"`, or (LP-186) the iPhone app's APNs token as `"apns:<token>"`, so devices
 * stay one collection with one unique address. `sandbox`: an iPhone build from Xcode, whose token
 * belongs to Apple's development push service.
 */
export interface PushTarget {
  endpoint: string;
  keys?: { p256dh: string; auth: string };
  platform?: 'fcm' | 'apns';
  sandbox?: boolean;
}
export const FCM_PREFIX = 'fcm:';
export const APNS_PREFIX = 'apns:';
const APNS_HOSTS = { production: 'api.push.apple.com', sandbox: 'api.sandbox.push.apple.com' } as const;
/** Apple accepts a provider token for up to an hour and refuses a new one more than every 20 minutes. */
const APNS_TOKEN_MS = 40 * 60 * 1000;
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
  private apnsKey?: KeyObject;
  private apnsToken?: { value: string; at: number };
  private readonly apnsSessions = new Map<string, ClientHttp2Session>();
  constructor(@Inject(CONFIG) private readonly config: AppConfig) {}

  /** Anything can be sent: Web Push, the Android app, the iPhone app. */
  get configured(): boolean {
    return !!this.config.push || !!this.config.fcm || !!this.config.apns;
  }
  /** LP-134: the Android app can receive notifications. */
  get nativeConfigured(): boolean {
    return !!this.config.fcm;
  }
  /** LP-186: the iPhone app can receive notifications. */
  get iosConfigured(): boolean {
    return !!this.config.apns;
  }
  get publicKey(): string | undefined {
    return this.config.push?.publicKey;
  }

  /** `replyTo`: the conversation a message notification may answer inline (Android). */
  async send(target: PushTarget, payload: PushPayload, channel = 'social', replyTo?: string): Promise<SendResult> {
    if (target.platform === 'fcm') return this.sendFcm(target.endpoint.slice(FCM_PREFIX.length), payload, channel, replyTo);
    if (target.platform === 'apns') return this.sendApns(target.endpoint.slice(APNS_PREFIX.length), target.sandbox === true, apnsPayload(payload, channel, replyTo), payload.tag);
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

  /**
   * LP-186: one alert to an iPhone, straight to Apple over HTTP/2 with a provider token signed by
   * our .p8 key. A token Apple calls bad for its service is tried once at the other one (a build
   * from Xcode uses the development service), then forgotten.
   */
  private async sendApns(token: string, sandbox: boolean, body: object, tag: string): Promise<SendResult> {
    if (!/^[0-9a-f]{32,200}$/i.test(token) || !this.config.apns) return 'failed';
    const first = await this.postApns(sandbox ? 'sandbox' : 'production', token, body, tag);
    if (first !== 'bad') return first;
    const second = await this.postApns(sandbox ? 'production' : 'sandbox', token, body, tag);
    return second === 'bad' ? 'gone' : second;
  }

  private async postApns(service: keyof typeof APNS_HOSTS, token: string, body: object, tag: string): Promise<SendResult | 'bad'> {
    const apns = this.config.apns!;
    let session: ClientHttp2Session;
    try {
      session = this.apnsSession(APNS_HOSTS[service]);
    } catch {
      this.logger.warn('APNs delivery failed (network)');
      return 'failed';
    }
    return new Promise((resolve) => {
      let status = 0;
      let text = '';
      const request = session.request({
        ':method': 'POST',
        ':path': `/3/device/${token}`,
        authorization: `bearer ${this.apnsProviderToken()}`,
        'apns-topic': apns.topic,
        'apns-push-type': 'alert',
        'apns-priority': '10',
        'apns-expiration': String(Math.floor(Date.now() / 1000) + TTL_SECONDS),
        // A newer notification about the same thing replaces the older one on the phone.
        'apns-collapse-id': apnsCollapseId(tag),
        'content-type': 'application/json',
      });
      const timer = setTimeout(() => {
        request.close();
        this.logger.warn('APNs delivery failed (timeout)');
        resolve('failed');
      }, TIMEOUT_MS);
      request.setEncoding('utf8');
      request.on('response', (headers) => (status = Number(headers[':status'] ?? 0)));
      request.on('data', (chunk: string) => (text += chunk));
      request.on('error', () => {
        clearTimeout(timer);
        this.logger.warn('APNs delivery failed (network)');
        resolve('failed');
      });
      request.on('end', () => {
        clearTimeout(timer);
        if (status === 200) return resolve('ok');
        const reason = (() => {
          try {
            return String((JSON.parse(text) as { reason?: string }).reason ?? '');
          } catch {
            return '';
          }
        })();
        // The app was removed (410), or the token is not one of this service's.
        if (status === 410 || reason === 'Unregistered') return resolve('gone');
        if (reason === 'BadDeviceToken') return resolve('bad');
        if (reason === 'DeviceTokenNotForTopic') return resolve('gone');
        if (reason === 'ExpiredProviderToken') this.apnsToken = undefined;
        // Never log the token: it addresses that phone.
        this.logger.warn(`APNs delivery failed (${status} ${reason})`);
        resolve('failed');
      });
      request.end(JSON.stringify(body));
    });
  }

  /** One connection per Apple host, kept open between pushes as Apple asks; never holds the process. */
  private apnsSession(host: string): ClientHttp2Session {
    const open = this.apnsSessions.get(host);
    if (open && !open.closed && !open.destroyed) return open;
    const session = connect(`https://${host}`);
    session.on('error', () => this.apnsSessions.delete(host));
    session.on('close', () => this.apnsSessions.delete(host));
    session.on('goaway', () => this.apnsSessions.delete(host));
    session.unref();
    this.apnsSessions.set(host, session);
    return session;
  }

  /** The ES256 provider token (a JWT signed with the .p8 key), renewed every 40 minutes. */
  private apnsProviderToken(): string {
    const apns = this.config.apns!;
    if (this.apnsToken && Date.now() - this.apnsToken.at < APNS_TOKEN_MS) return this.apnsToken.value;
    this.apnsKey ??= createPrivateKey(apns.privateKey);
    const at = Date.now();
    const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const unsigned = `${part({ alg: 'ES256', kid: apns.keyId })}.${part({ iss: apns.teamId, iat: Math.floor(at / 1000) })}`;
    const signature = sign('sha256', Buffer.from(unsigned), { key: this.apnsKey, dsaEncoding: 'ieee-p1363' }).toString('base64url');
    this.apnsToken = { value: `${unsigned}.${signature}`, at };
    return this.apnsToken.value;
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

/**
 * LP-186: what an iPhone shows. The system draws it from `aps` (the app need not run): title and
 * body, the sound, the icon's badge, grouped per channel (`thread-id`), and the "message" category
 * (with Reply) when it may be answered inline. `url`, `tag` and `replyTo` are the app's, for the tap
 * and the reply.
 */
export function apnsPayload(payload: PushPayload, channel: string, replyTo?: string) {
  return {
    aps: {
      alert: { title: payload.title, body: payload.body },
      sound: 'default',
      badge: payload.badge ?? 0,
      'thread-id': channel,
      ...(replyTo ? { category: 'message' } : {}),
    },
    url: payload.url,
    tag: payload.tag,
    ...(replyTo ? { replyTo } : {}),
  };
}

/**
 * The notification's identifier on the iPhone: the tag itself when it fits APNs' 64 bytes (so the
 * app can remove it by tag), else its hash. `LpPushPlugin.swift` works it out the same way.
 */
export function apnsCollapseId(tag: string): string {
  return Buffer.byteLength(tag, 'utf8') <= 64 ? tag : topicFor(tag);
}

/** A Topic header is at most 32 URL-safe base64 characters. */
export function topicFor(tag: string): string {
  return createHash('sha256').update(tag).digest('base64url').slice(0, 32);
}

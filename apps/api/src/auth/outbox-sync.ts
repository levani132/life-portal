import { createHmac, timingSafeEqual } from 'node:crypto';
import { Body, Controller, Headers, HttpCode, Inject, Injectable, Post, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectModel } from '@nestjs/mongoose';
import type { Model } from 'mongoose';
import type { JwtPayload } from '@life-portal/shared-types';
import { CONFIG, type AppConfig } from '../config/configuration';
import { AsPerson } from './acting';
import { CurrentUser, TokenAuth } from './current-user.decorator';
import type { AuthenticatedUser } from './jwt.strategy';
import { User } from './schemas/user.schema';
import { SessionsService } from './sessions.service';

/**
 * LP-138: what lets the phone send queued writes while the app is closed (iOS BGTaskScheduler,
 * Android WorkManager). The app asks for a key tied to its own sign-in session; the phone keeps
 * it and exchanges it for a ten-minute token that may only send Training, Food and Social writes
 * (`scope: 'outbox'`, enforced in `JwtStrategy`). Nothing is stored: the key is a signature over
 * the person and the session, and it stops working when that session ends (sign-out, "sign out
 * everywhere", a password change), so it can never outlive the sign-in it came from.
 */
export const OUTBOX_TOKEN_SECONDS = 600;

/** The only routes an outbox token opens, and only to write. */
export const OUTBOX_SCOPE_PATHS = /^\/api\/(training|nutrition|posts|social)(\/|\?|$)/;
/**
 * LP-134: one more, a reply typed into a message notification on Android: sending a message to a
 * conversation, nothing else in Messages (not reading, opening or forwarding).
 */
export const NOTIFICATION_REPLY_PATH = /^\/api\/messages\/conversations\/[0-9a-f]{24}\/messages\/?$/;
const WRITES = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export function outboxMayCall(method: string, path: string): boolean {
  const verb = method.toUpperCase();
  if (verb === 'POST' && NOTIFICATION_REPLY_PATH.test(path)) return true;
  return WRITES.has(verb) && OUTBOX_SCOPE_PATHS.test(path) && !/^\/api\/training\/live-workout/.test(path);
}

@Injectable()
export class OutboxSyncKeys {
  constructor(@Inject(CONFIG) private readonly config: AppConfig) {}

  private sign(payload: string): string {
    return createHmac('sha256', `${this.config.jwtSecret}:outbox-sync`).update(payload).digest('base64url');
  }

  issue(userId: string, sessionId: string): string {
    const payload = `v1.${userId}.${sessionId}`;
    return `${payload}.${this.sign(payload)}`;
  }

  read(key: string | undefined): { userId: string; sessionId: string } | null {
    const parts = (key ?? '').split('.');
    if (parts.length !== 4 || parts[0] !== 'v1') return null;
    const expected = Buffer.from(this.sign(parts.slice(0, 3).join('.')));
    const given = Buffer.from(parts[3]);
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    return { userId: parts[1], sessionId: parts[2] };
  }
}

@Controller('sync')
export class OutboxSyncController {
  constructor(
    private readonly keys: OutboxSyncKeys,
    private readonly sessions: SessionsService,
    private readonly jwt: JwtService,
    @Inject(CONFIG) private readonly config: AppConfig,
    @InjectModel(User.name) private readonly users: Model<User>,
  ) {}

  /** The signed-in app asks for its phone's key. Never while acting as a page. */
  @AsPerson()
  @Post('device-key')
  @HttpCode(200)
  deviceKey(@CurrentUser() user: AuthenticatedUser) {
    return { key: this.keys.issue(user.actorId ?? user.userId, user.sessionId) };
  }

  /** The phone, in the background: its key for a short token that only sends queued writes. */
  @TokenAuth()
  @Post('token')
  @HttpCode(200)
  async token(@Headers('x-sync-key') key: string | undefined, @Body() _body: unknown) {
    const owner = this.keys.read(key);
    if (!owner || !(await this.sessions.isLive(owner.userId, owner.sessionId)))
      throw new UnauthorizedException('This phone is signed out. Open LifePortal to send what is waiting.');
    const user = await this.users.findById(owner.userId).select('email roles').lean<{ email: string; roles?: string[] }>();
    if (!user) throw new UnauthorizedException('This account no longer exists.');
    const accessToken = await this.jwt.signAsync(
      { sub: owner.userId, email: user.email, roles: user.roles ?? [], sid: owner.sessionId, typ: 'access', scope: 'outbox' } satisfies Omit<JwtPayload, 'iat' | 'exp'>,
      { secret: this.config.jwtSecret, expiresIn: OUTBOX_TOKEN_SECONDS },
    );
    return { accessToken, expiresIn: OUTBOX_TOKEN_SECONDS };
  }
}

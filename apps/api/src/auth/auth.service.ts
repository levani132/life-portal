import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Optional,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { randomBytes, randomUUID } from 'node:crypto';
import * as bcrypt from 'bcryptjs';
import { pageHasNoActiveManager } from '@life-portal/shared-domain';
import { LEGAL_VERSION, type SuspendedAccount, type AuthSession, type AuthTokens, type JwtPayload, type RefreshRefusal, type User as UserDto } from '@life-portal/shared-types';
import { CONFIG, type AppConfig } from '../config/configuration';
import { User, type UserDocument } from './schemas/user.schema';
import { SessionsService } from './sessions.service';
import { EmailVerificationService } from './email-verification.service';
import { tokenHash } from './session-rules';
import type { ChangePasswordDto, LoginDto, RegisterDto } from './dto/auth.dto';
import { RATE_RULES } from './security/rate-limit-rules';
import { MAILER, type Mailer } from '../mail/mailer';
import { accountSuspendedEmail,
  passwordSetByAdminEmail,
  pageSuspendedEmail, supportAddress } from './emails';
import { PASSWORD_MESSAGES, passwordProblem } from './security/password-policy';
import { SecurityService, type RequestContext } from './security/security.service';

export const BCRYPT_ROUNDS = 12;

/**
 * A real bcrypt hash of a random secret, made once. An unknown email is checked against it so the
 * answer takes as long as for a known one. (The string used before #27 was not a valid hash, so
 * bcrypt gave up at once: about 1 ms against 280 ms, which revealed which emails exist.)
 */
let dummyHash: Promise<string> | undefined;
function timingDummy(): Promise<string> {
  dummyHash ??= bcrypt.hash(randomBytes(16).toString('hex'), BCRYPT_ROUNDS);
  return dummyHash;
}

/** Throws a 400 with a readable message when `password` breaks the policy. */
export function assertPasswordPolicy(password: string, email?: string): void {
  const problem = passwordProblem(password, email);
  if (problem) throw new BadRequestException({ code: 'WEAK_PASSWORD', reason: problem, message: PASSWORD_MESSAGES[problem] });
}

@Injectable()
export class AuthService {
  constructor(
    @InjectModel(User.name) private readonly userModel: Model<User>,
    private readonly jwt: JwtService,
    @Inject(CONFIG) private readonly config: AppConfig,
    private readonly sessions: SessionsService,
    private readonly security: SecurityService,
    private readonly verification: EmailVerificationService,
    @Optional() @Inject(MAILER) private readonly mailer: Mailer | null = null,
  ) {
    void timingDummy();
  }

  async register(dto: RegisterDto, device = 'Unknown device', ctx: RequestContext = {}): Promise<AuthSession> {
    await this.security.hit(RATE_RULES.registerByIp, ctx.ip, ctx);
    // When an invite code is configured, registration is closed without it. This is what
    // keeps a publicly deployed instance from accepting strangers.
    if (this.config.registrationInviteCode && dto.inviteCode !== this.config.registrationInviteCode) {
      throw new ForbiddenException('A valid invite code is required to register.');
    }

    const email = dto.email.toLowerCase().trim();
    assertPasswordPolicy(dto.password, email);
    // Registration is open since 2026-11-22, so this answer lets anyone test whether an address
    // has an account. Still to do (docs/ROADMAP.md): make it generic.
    if (await this.userModel.exists({ email })) {
      throw new ConflictException('That email is already registered.');
    }

    const created = await this.userModel.create({
      email,
      name: dto.name.trim(),
      passwordHash: await bcrypt.hash(dto.password, BCRYPT_ROUNDS),
      roles: ['owner'],
      cohort: 'production',
      ...(dto.agreed ? { agreedAt: new Date(), agreedVersion: LEGAL_VERSION } : {}),
    });

    await this.security.record('register', ctx, String(created._id));
    this.verification.sendAfterRegister(String(created._id), created.name, created.email, ctx);
    return this.issueSession(created, device);
  }

  async login(dto: LoginDto, device = 'Unknown device', ctx: RequestContext = {}): Promise<AuthSession> {
    await this.security.hit(RATE_RULES.loginByIp, ctx.ip, ctx);
    const user = await this.authenticateCredentials(dto, ctx);
    await this.security.record('login_succeeded', ctx, String(user._id));
    return this.issueSession(user, device);
  }

  /**
   * Checks an email and password. Used by sign-in and by the MCP OAuth page, so both share the
   * per-account limit. The answer and the work are the same whether or not the email exists.
   */
  async authenticateCredentials(dto: LoginDto, ctx: RequestContext = {}): Promise<UserDocument> {
    const email = dto.email.toLowerCase().trim();
    await this.security.hit(RATE_RULES.loginByAccount, email, ctx);
    const user = await this.userModel.findOne({ email }).select('+passwordHash');

    const hash = user?.passwordHash ?? (await timingDummy());
    const matches = await bcrypt.compare(dto.password, hash);
    // Spec 040: nobody signs in as a page, whatever its row holds.
    if (!user || !matches || user.kind === 'page') {
      await this.security.record('login_failed', ctx, user ? String(user._id) : undefined);
      throw new UnauthorizedException('Incorrect email or password.');
    }

    user.lastLoginAt = new Date();
    await user.save();
    return user;
  }

  /**
   * Rotates a refresh token (issue #27). The token must belong to a live session and be that
   * session's current token; see `SessionsService.rotate` for how a race differs from a replay.
   * A token from before sessions existed (no `sid`) is refused: those could not be revoked.
   */
  async refresh(refreshToken: string, ctx: RequestContext = {}): Promise<AuthTokens> {
    await this.security.hit(RATE_RULES.refreshByIp, ctx.ip, ctx);
    let payload: JwtPayload;
    try {
      payload = await this.jwt.verifyAsync<JwtPayload>(refreshToken, { secret: this.config.jwtSecret });
    } catch {
      throw refused('SESSION_ENDED', 'Your session has expired. Please sign in again.');
    }
    if (payload.typ !== 'refresh') {
      throw new UnauthorizedException('That token cannot be used to refresh a session.');
    }
    if (!payload.sid) {
      throw refused('LEGACY_SESSION', 'Sign-in was upgraded for security. Please sign in again.');
    }

    const user = await this.userModel.findById(payload.sub);
    if (!user || user.suspendedAt) throw refused('SESSION_ENDED', 'Your session has been signed out.');

    const next = await this.signTokens(user, payload.sid);
    const refusal = await this.sessions.rotate({
      id: payload.sid,
      userId: String(user._id),
      presentedHash: tokenHash(refreshToken),
      nextHash: tokenHash(next.refreshToken),
      expiresAt: this.sessionExpiry(),
    });
    if (refusal) {
      if (refusal === 'REFRESH_REUSED') await this.security.record('refresh_replay', ctx, String(user._id));
      if (refusal === 'REFRESH_SUPERSEDED') {
        throw new ConflictException({
          code: refusal,
          message: 'This session was just refreshed elsewhere on this device.',
        });
      }
      throw refused(refusal, 'Your session has been signed out.');
    }
    return next;
  }

  /** Signs this device out. Other devices stay signed in. */
  async logout(userId: string, sessionId: string, ctx: RequestContext = {}): Promise<{ success: true }> {
    await this.sessions.revoke(userId, sessionId, 'logout');
    await this.security.record('logout', ctx, userId);
    return { success: true };
  }

  /** Signs every device out, this one included. */
  async logoutAll(userId: string, ctx: RequestContext = {}): Promise<{ success: true; ended: number }> {
    const ended = await this.sessions.revokeAll(userId, 'logout_all');
    await this.security.record('logout_all', ctx, userId);
    return { success: true, ended };
  }

  /** Changing the password keeps this session and signs every other one out. */
  async changePassword(
    userId: string,
    sessionId: string,
    dto: ChangePasswordDto,
    ctx: RequestContext = {},
  ): Promise<{ success: true }> {
    await this.security.hit(RATE_RULES.changePasswordByUser, userId, ctx);
    const user = await this.userModel.findById(userId).select('+passwordHash');
    if (user && !user.passwordHash) {
      // #28: an account made with Google has no password to check. Adding one goes through
      // "Forgot password", which proves the inbox.
      throw new BadRequestException({
        code: 'NO_PASSWORD',
        message: 'Your account signs in with Google and has no password yet. To add one, use "Forgot password" on the sign-in page.',
      });
    }
    if (!user || !(await bcrypt.compare(dto.currentPassword, user.passwordHash as string))) {
      await this.security.record('password_change_failed', ctx, userId);
      throw new UnauthorizedException('Your current password is incorrect.');
    }
    assertPasswordPolicy(dto.newPassword, user.email);
    if (await bcrypt.compare(dto.newPassword, user.passwordHash as string)) {
      throw new BadRequestException({ code: 'SAME_PASSWORD', message: 'Choose a password different from your current one.' });
    }
    user.passwordHash = await bcrypt.hash(dto.newPassword, BCRYPT_ROUNDS);
    await user.save();
    await this.sessions.revokeAll(userId, 'password_change', sessionId);
    await this.security.record('password_changed', ctx, userId);
    return { success: true };
  }

  /**
   * The developer sets a temporary password, on the person's request (owner, 2026-11-29): the
   * usual rules apply, every device is signed out, the security log records it and the person is
   * emailed. Never the developer's own account, never a page. Who may do this is the caller's check.
   */
  async setPasswordAsAdmin(personId: string, password: string, ctx: RequestContext = {}): Promise<{ success: true }> {
    if (!Types.ObjectId.isValid(personId)) throw new BadRequestException('Unknown account.');
    if (personId === this.config.developerUserId) throw new BadRequestException('Change your own password in Settings → Account.');
    const user = await this.userModel.findById(personId).select('+passwordHash email name kind');
    if (!user || user.kind === 'page') throw new BadRequestException('Unknown account.');
    assertPasswordPolicy(password, user.email);
    user.passwordHash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    await user.save();
    await this.sessions.revokeAll(personId, 'password_reset');
    await this.security.record('password_set_by_admin', ctx, personId);
    if (this.mailer) void this.mailer.send(passwordSetByAdminEmail(user.email, user.name, supportAddress(this.config.mail?.from))).catch(() => undefined);
    return { success: true };
  }

  /**
   * Suspends an account (spec 039): every device is signed out and it cannot sign in again
   * until it is restored. Who may do this is the caller's check.
   */
  async suspend(userId: string, reason: string, ctx: RequestContext = {}): Promise<{ success: true }> {
    if (!Types.ObjectId.isValid(userId)) throw new BadRequestException('Unknown account.');
    if (userId === this.config.developerUserId) throw new BadRequestException('The developer account cannot be suspended.');
    const result = await this.userModel.updateOne({ _id: userId }, { $set: { suspendedAt: new Date(), suspendedReason: reason.trim().slice(0, 200) } });
    if (!result.matchedCount) throw new BadRequestException('Unknown account.');
    await this.sessions.revokeAll(userId, 'suspended');
    await this.security.record('account_suspended', ctx, userId);
    const user = await this.userModel.findById(userId).select('email name kind managers').lean();
    // Spec 045: a page stays up while any of its managers can act; with none left it is suspended too.
    if (user && user.kind !== 'page') await this.suspendOrphanedPages(userId);
    if (this.mailer && user) {
      const rules = this.config.webBaseUrl ? `${this.config.webBaseUrl}/rules` : undefined;
      const support = supportAddress(this.config.mail?.from);
      if (user.kind === 'page') {
        // Spec 040: a page has no mailbox. Its managers are told, and keep their own accounts.
        const managers = await this.userModel.find({ _id: { $in: (user.managers ?? []).filter((id) => Types.ObjectId.isValid(id)) } }).select('email name').lean();
        for (const manager of managers) void this.mailer.send(pageSuspendedEmail(manager.email, manager.name, user.name, rules, support)).catch(() => undefined);
      } else {
        void this.mailer.send(accountSuspendedEmail(user.email, user.name, rules, support)).catch(() => undefined);
      }
    }
    return { success: true };
  }

  /** Every suspended account, newest first, for the developer's list. */
  async suspendedAccounts(): Promise<SuspendedAccount[]> {
    const rows = await this.userModel
      .find({ suspendedAt: { $exists: true } })
      .sort({ suspendedAt: -1 })
      .limit(200)
      .select('name suspendedAt suspendedReason')
      .lean();
    return rows.map((row) => ({
      id: String(row._id),
      name: row.name,
      suspendedAt: (row.suspendedAt as Date).toISOString(),
      ...(row.suspendedReason ? { reason: row.suspendedReason } : {}),
    }));
  }

  /** Spec 045: pages this person manages whose every manager is now suspended. */
  private async suspendOrphanedPages(personId: string): Promise<void> {
    const pages = await this.userModel.find({ kind: 'page', managers: personId, suspendedAt: { $exists: false } }).select('managers').lean();
    for (const page of pages) {
      const managers = page.managers ?? [];
      const suspended = new Set(
        (await this.userModel.find({ _id: { $in: managers.filter((id) => Types.ObjectId.isValid(id)) }, suspendedAt: { $exists: true } }).select('_id').lean()).map((row) => String(row._id)),
      );
      if (pageHasNoActiveManager(managers, suspended))
        await this.userModel.updateOne(
          { _id: page._id, suspendedAt: { $exists: false } },
          { $set: { suspendedAt: new Date(), suspendedReason: 'None of its managers can act for it.', suspendedForManagers: true } },
        );
    }
  }

  async unsuspend(userId: string, ctx: RequestContext = {}): Promise<{ success: true }> {
    if (!Types.ObjectId.isValid(userId)) throw new BadRequestException('Unknown account.');
    await this.userModel.updateOne({ _id: userId }, { $unset: { suspendedAt: 1, suspendedReason: 1 } });
    // Spec 045: a page suspended only for want of a manager comes back with one.
    await this.userModel.updateMany({ kind: 'page', managers: userId, suspendedForManagers: true }, { $unset: { suspendedAt: 1, suspendedReason: 1, suspendedForManagers: 1 } });
    await this.security.record('account_restored', ctx, userId);
    return { success: true };
  }

  async findById(userId: string): Promise<UserDto> {
    const user = await this.userModel.findById(userId);
    if (!user) throw new UnauthorizedException('Account not found.');
    return user.toJSON() as unknown as UserDto;
  }

  /** Whether registration is closed without an invite code, and whether `code` opens it. */
  inviteAccepted(code: string | undefined): boolean {
    return !this.config.registrationInviteCode || code === this.config.registrationInviteCode;
  }

  get inviteRequired(): boolean {
    return Boolean(this.config.registrationInviteCode);
  }

  /** A new account without a password, for Continue with Google (#28). The caller checked the invite. */
  async createPasswordless(input: { email: string; name: string; emailVerifiedAt: Date }, ctx: RequestContext): Promise<UserDocument> {
    const created = await this.userModel.create({
      email: input.email.toLowerCase().trim(),
      name: input.name.trim().slice(0, 120) || input.email.split('@')[0],
      roles: ['owner'],
      cohort: 'production',
      emailVerifiedAt: input.emailVerifiedAt,
      // The agreement is stated beside every "Continue with Google" button.
      agreedAt: new Date(),
      agreedVersion: LEGAL_VERSION,
    });
    await this.security.record('register', ctx, String(created._id), 'google');
    return created;
  }

  /** Starts a normal session for someone another method has signed in (#28). */
  async startSession(userId: string, device: string): Promise<AuthSession> {
    const user = await this.userModel.findById(userId);
    if (!user || user.kind === 'page') throw new UnauthorizedException('Account not found.');
    user.lastLoginAt = new Date();
    await user.save();
    return this.issueSession(user, device);
  }

  private async issueSession(user: UserDocument, device: string): Promise<AuthSession> {
    if (user.suspendedAt) throw suspended();
    const sessionId = new Types.ObjectId();
    const tokens = await this.signTokens(user, String(sessionId));
    await this.sessions.create({
      id: sessionId,
      userId: String(user._id),
      tokenHash: tokenHash(tokens.refreshToken),
      device,
      expiresAt: this.sessionExpiry(),
    });
    // The single pre-#27 refresh hash is dead weight now; drop it when its owner signs in.
    await this.userModel.updateOne({ _id: user._id, refreshTokenHash: { $exists: true } }, { $unset: { refreshTokenHash: 1 } });

    return { ...tokens, user: user.toJSON() as unknown as UserDto };
  }

  private async signTokens(user: UserDocument, sid: string): Promise<AuthTokens> {
    const base = { sub: String(user._id), email: user.email, roles: user.roles, sid };
    const accessToken = await this.jwt.signAsync(
      { ...base, typ: 'access' } satisfies Omit<JwtPayload, 'iat' | 'exp'>,
      { secret: this.config.jwtSecret, expiresIn: this.config.accessTokenTtlSeconds },
    );
    // `jti` makes every refresh token unique, so its hash identifies exactly one token.
    const refreshToken = await this.jwt.signAsync(
      { ...base, typ: 'refresh', jti: randomUUID() } satisfies Omit<JwtPayload, 'iat' | 'exp'>,
      { secret: this.config.jwtSecret, expiresIn: this.config.refreshTokenTtlSeconds },
    );
    return { accessToken, refreshToken, expiresIn: this.config.accessTokenTtlSeconds };
  }

  private sessionExpiry(): Date {
    return new Date(Date.now() + this.config.refreshTokenTtlSeconds * 1000);
  }
}

function refused(code: RefreshRefusal, message: string): UnauthorizedException {
  return new UnauthorizedException({ code, message });
}

/** What a suspended account is told at every way of signing in (spec 039). */
function suspended(): ForbiddenException {
  return new ForbiddenException({
    code: 'ACCOUNT_SUSPENDED',
    message: 'This account has been suspended for breaking the rules. If you think this is a mistake, write to support.',
  });
}

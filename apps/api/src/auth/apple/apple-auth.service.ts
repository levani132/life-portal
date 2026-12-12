import { BadRequestException, Inject, Injectable, Logger, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model } from 'mongoose';
import type { SignInMethods } from '@life-portal/shared-types';
import { CONFIG, type AppConfig, type AppleConfig } from '../../config/configuration';
import { RATE_RULES } from '../security/rate-limit-rules';
import { SecurityService, type RequestContext } from '../security/security.service';
import { GoogleAuthService } from '../google/google-auth.service';
import { flowClick, isBindingHash, safeReturnTo, secret, sha256 } from '../google/google-rules';
import { OAuthFlow, UserIdentity, type GoogleOutcome, type ProviderGrant } from '../google/google.schemas';
import { APPLE_ISSUER, AppleTokenError, appleRefreshToken, openSecret, revokeAppleToken, sealSecret, verifyAppleIdToken, type AppleClaims } from './apple-client';

const START_TTL = 10 * 60_000;

/**
 * Sign in with Apple (LP-139). Two ways in, one set of rules (`GoogleAuthService.decide()`, the
 * same as Continue with Google: never linked by email alone).
 *
 * - The iPhone app: `nativeStart` hands out a one-time nonce bound to the web view's binding
 *   secret; Apple's sheet signs a token over it; `native` checks it and answers the same one-time
 *   code the Google callback gives, which the web view trades at `/auth/google/exchange`.
 * - The website and the Android app: `start` sends the browser to Apple's page; Apple posts back to
 *   `callback`, which ends like Google's callback.
 *
 * Apple's refresh token is kept, sealed, only so that deleting the account (or unlinking Apple)
 * can revoke it, as Apple requires.
 */
@Injectable()
export class AppleAuthService {
  private readonly logger = new Logger('AppleAuth');

  constructor(
    @InjectModel(OAuthFlow.name) private readonly flows: Model<OAuthFlow>,
    @InjectModel(UserIdentity.name) private readonly identities: Model<UserIdentity>,
    @Inject(CONFIG) private readonly config: AppConfig,
    private readonly google: GoogleAuthService,
    private readonly security: SecurityService,
  ) {}

  get capabilities(): { native: boolean; web: boolean } {
    return { native: Boolean(this.config.apple), web: Boolean(this.config.apple?.web && this.config.webBaseUrl) };
  }

  async nativeStart(input: { binding: string; returnTo?: string }, ctx: RequestContext): Promise<{ nonce: string }> {
    this.apple();
    await this.security.hit(RATE_RULES.googleByIp, ctx.ip, ctx);
    const nonce = secret();
    await this.flows.create({
      kind: 'start',
      keyHash: sha256(nonce),
      bindingHash: input.binding,
      nonce,
      intent: 'signin',
      provider: 'apple',
      returnTo: safeReturnTo(input.returnTo),
      expiresAt: new Date(Date.now() + START_TTL),
    });
    return { nonce };
  }

  async native(input: { nonce: string; identityToken: string; authorizationCode?: string; name?: string }, ctx: RequestContext): Promise<{ code: string }> {
    const config = this.apple();
    await this.security.hit(RATE_RULES.googleByIp, ctx.ip, ctx);
    const flow = await this.flows
      .findOneAndDelete({ kind: 'start', keyHash: sha256(input.nonce), provider: 'apple', expiresAt: { $gt: new Date() } })
      .lean();
    if (!flow?.nonce) throw new BadRequestException({ code: 'GOOGLE_EXPIRED', message: 'This sign-in has expired. Start again.' });
    const outcome = await this.outcome(config, input.identityToken, flow.nonce, [config.bundleId], {
      code: input.authorizationCode,
      name: input.name,
    }, ctx);
    const target = await this.google.finish({ ...flow, app: false }, outcome);
    return { code: target.slice(target.indexOf('#code=') + 6) };
  }

  /** The website or the Android app: where to send the browser (Apple's page, or back with an error). */
  async start(input: { binding?: unknown; returnTo?: unknown; app?: unknown; trybe?: unknown; trybeAt?: unknown; trybeVia?: unknown }, ctx: RequestContext): Promise<string> {
    const config = this.apple();
    const web = config.web;
    if (!web || !this.config.webBaseUrl) throw unavailable();
    await this.security.hit(RATE_RULES.googleByIp, ctx.ip, ctx);
    if (!isBindingHash(input.binding)) return `${this.config.webBaseUrl}/auth/google#error=failed`;
    const state = secret();
    const nonce = secret();
    await this.flows.create({
      kind: 'start',
      keyHash: sha256(state),
      bindingHash: input.binding,
      nonce,
      intent: 'signin',
      provider: 'apple',
      app: input.app === '1' || undefined,
      returnTo: safeReturnTo(input.returnTo),
      // LP-341: the creator link's code on the starting page, for a new account.
      ...flowClick(input.trybe, input.trybeAt, new Date(), input.trybeVia),
      expiresAt: new Date(Date.now() + START_TTL),
    });
    const query = new URLSearchParams({
      response_type: 'code id_token',
      response_mode: 'form_post',
      client_id: web.servicesId,
      redirect_uri: web.redirectUri,
      scope: 'name email',
      state,
      nonce,
    });
    return `${APPLE_ISSUER}/auth/authorize?${query}`;
  }

  /** Apple's page posts here. Answers where to send the browser; never throws. */
  async callback(body: { state?: unknown; code?: unknown; id_token?: unknown; user?: unknown; error?: unknown }, ctx: RequestContext): Promise<string> {
    const fallback = `${this.config.webBaseUrl}/auth/google#error=`;
    try {
      const config = this.apple();
      const state = typeof body.state === 'string' ? body.state : '';
      const flow = state
        ? await this.flows.findOneAndDelete({ kind: 'start', keyHash: sha256(state), provider: 'apple', expiresAt: { $gt: new Date() } }).lean()
        : null;
      if (!flow?.nonce || !config.web) return `${fallback}expired`;
      let outcome: GoogleOutcome;
      if (body.error !== undefined || typeof body.id_token !== 'string') {
        outcome = { kind: 'error', code: body.error === 'user_cancelled_authorize' ? 'cancelled' : 'failed' };
      } else {
        outcome = await this.outcome(config, body.id_token, flow.nonce, [config.web.servicesId], {
          code: typeof body.code === 'string' ? body.code : undefined,
          redirectUri: config.web.redirectUri,
          name: nameFrom(body.user),
        }, ctx);
      }
      return await this.google.finish(flow, outcome);
    } catch (error) {
      this.logger.error(`Apple callback failed: ${(error as Error).name}`);
      return `${fallback}failed`;
    }
  }

  /** Removes the Apple link (and revokes it at Apple), unless it is the only way in. */
  async unlink(userId: string, ctx: RequestContext): Promise<SignInMethods> {
    const methods = await this.google.methods(userId);
    if (!methods.apple) throw new NotFoundException('Apple is not linked to this account.');
    if (!methods.password && !methods.google) {
      throw new BadRequestException({
        code: 'LAST_SIGN_IN_METHOD',
        message: 'Apple is the only way into this account. Add a password first ("Forgot password" on the sign-in page), then unlink Apple.',
      });
    }
    await this.revokeFor(userId);
    await this.identities.deleteOne({ userId, provider: 'apple' });
    await this.security.record('apple_unlinked', ctx, userId);
    return { ...methods, apple: null };
  }

  /** Revokes this account's Apple link at Apple, if there is one. Never throws. */
  async revokeFor(userId: string): Promise<void> {
    const row = await this.identities.findOne({ userId, provider: 'apple' }).select('+refreshToken').lean();
    await revokeAppleIdentity(this.config, row ?? undefined);
  }

  private async outcome(
    config: AppleConfig,
    identityToken: string,
    nonce: string,
    audiences: string[],
    extra: { code?: string; redirectUri?: string; name?: string },
    ctx: RequestContext,
  ): Promise<GoogleOutcome> {
    let claims: AppleClaims;
    try {
      claims = await verifyAppleIdToken(identityToken, { audiences, expectedNonce: nonce });
    } catch (error) {
      if (!(error instanceof AppleTokenError)) throw error;
      this.logger.warn(`Apple sign-in refused: ${error.message}`);
      await this.security.record('apple_failed', ctx, undefined, 'token');
      return { kind: 'error', code: 'failed' };
    }
    const grant = await this.grant(config, claims.audience, extra.code, extra.redirectUri);
    const outcome = await this.google.decide({ sub: claims.sub, email: claims.email, emailVerified: claims.emailVerified, name: extra.name }, 'signin', undefined, 'apple', grant);
    if (outcome.kind === 'error') await this.security.record('apple_failed', ctx, undefined, outcome.code);
    return outcome;
  }

  private async grant(config: AppleConfig, clientId: string, code?: string, redirectUri?: string): Promise<ProviderGrant> {
    if (!code) return { clientId };
    try {
      const refresh = await appleRefreshToken(config, { clientId, code, redirectUri });
      return { clientId, ...(refresh ? { refreshToken: sealSecret(refresh, this.config.jwtSecret) } : {}) };
    } catch {
      return { clientId };
    }
  }

  private apple(): AppleConfig {
    if (!this.config.apple) throw unavailable();
    return this.config.apple;
  }
}

/** Account deletion (spec 038) revokes the Apple link with this, from the raw identity row. */
export async function revokeAppleIdentity(config: AppConfig, row: { clientId?: string; refreshToken?: string } | undefined): Promise<boolean> {
  if (!config.apple || !row?.clientId || !row.refreshToken) return false;
  const refreshToken = openSecret(row.refreshToken, config.jwtSecret);
  if (!refreshToken) return false;
  return revokeAppleToken(config.apple, { clientId: row.clientId, refreshToken });
}

/** Apple's web page sends the name once, as JSON in `user`: `{"name":{"firstName","lastName"}}`. */
export function nameFrom(user: unknown): string | undefined {
  if (typeof user !== 'string') return undefined;
  try {
    const parsed = JSON.parse(user) as { name?: { firstName?: unknown; lastName?: unknown } };
    const parts = [parsed.name?.firstName, parsed.name?.lastName].filter((part): part is string => typeof part === 'string' && part.trim() !== '');
    return parts.length ? parts.join(' ').trim().slice(0, 80) : undefined;
  } catch {
    return undefined;
  }
}

function unavailable(): ServiceUnavailableException {
  return new ServiceUnavailableException({ code: 'APPLE_UNAVAILABLE', message: "Sign in with Apple isn't set up on this Life Portal." });
}

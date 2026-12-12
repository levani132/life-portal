import { Prop, Schema, SchemaFactory } from '@nestjs/mongoose';

/**
 * Another way to sign in to an account (issue #28). Keyed by the provider's stable subject id,
 * never by email: Google's `sub` stays the same when the person changes their Gmail address.
 */
@Schema({ collection: 'user_identities', versionKey: false })
export class UserIdentity {
  @Prop({ required: true })
  userId!: string;

  /** LP-139: Sign in with Apple uses the same table. */
  @Prop({ required: true, enum: ['google', 'apple'] })
  provider!: SignInProvider;

  @Prop({ required: true })
  subject!: string;

  /** The provider's email when it was linked or last used. Shown, never used to match. */
  @Prop()
  email?: string;

  @Prop({ required: true })
  linkedAt!: Date;

  @Prop()
  lastUsedAt?: Date;

  /**
   * Apple only (LP-139): which of our Apple client ids signed in (the app's bundle id or the
   * website's Services ID) and Apple's refresh token for it, sealed with `sealSecret()`. Kept only
   * so deleting the account can revoke the link, as Apple requires. Never selected by default and
   * never returned.
   */
  @Prop()
  clientId?: string;

  @Prop({ select: false })
  refreshToken?: string;
}
export const UserIdentitySchema = SchemaFactory.createForClass(UserIdentity);
UserIdentitySchema.index({ provider: 1, subject: 1 }, { unique: true });
UserIdentitySchema.index({ userId: 1, provider: 1 }, { unique: true });

/** What a finished Google round trip decided, waiting for the browser that started it. */
export type SignInProvider = 'google' | 'apple';

/** Apple's part of a link: which client id signed in and its sealed refresh token (LP-139). */
export interface ProviderGrant {
  clientId?: string;
  refreshToken?: string;
}

/**
 * What a finished Google (or, LP-139, Apple) round trip decided. `provider` is absent for Google,
 * so rows written before Apple existed read the same.
 */
export type GoogleOutcome =
  | { kind: 'signin'; userId: string }
  | { kind: 'linked'; userId: string }
  | { kind: 'needs_password'; userId: string; subject: string; email: string; provider?: 'apple'; grant?: ProviderGrant }
  | { kind: 'needs_invite'; subject: string; email: string; name: string; provider?: 'apple'; grant?: ProviderGrant }
  | { kind: 'error'; code: GoogleErrorCode };

export type { GoogleErrorCode } from '@life-portal/shared-types';
import type { GoogleErrorCode } from '@life-portal/shared-types';

/**
 * Short-lived Google sign-in state (issue #28), one collection for three kinds of row, each
 * found by the SHA-256 of a random value that only its holder has:
 *
 * - `start`: the `state` sent to Google, with the PKCE verifier, the nonce and the hash of the
 *   browser's binding secret. 10 minutes.
 * - `result`: the one-time code the callback hands the web app, with the outcome. 5 minutes.
 * - `link_ticket`: lets a signed-in person start a link without a bearer token in a URL. 2 minutes.
 *
 * Every row is spent with an atomic `findOneAndDelete`, so none works twice.
 */
@Schema({ collection: 'oauth_flows', versionKey: false })
export class OAuthFlow {
  @Prop({ required: true, enum: ['start', 'result', 'link_ticket'] })
  kind!: 'start' | 'result' | 'link_ticket';

  @Prop({ required: true, unique: true })
  keyHash!: string;

  /** SHA-256 of the secret the starting browser kept; the result needs the secret itself. */
  @Prop()
  bindingHash?: string;

  @Prop() codeVerifier?: string;
  @Prop() nonce?: string;
  @Prop({ enum: ['signin', 'link'] }) intent?: 'signin' | 'link';
  @Prop() userId?: string;
  @Prop() returnTo?: string;
  @Prop({ type: Object }) outcome?: GoogleOutcome;
  /** LP-139: `apple` for Sign in with Apple; absent for Google. */
  @Prop({ enum: ['apple'] }) provider?: 'apple';
  /** LP-139: started from the native app, so the result goes back to it, not to the website. */
  @Prop() app?: boolean;
  /**
   * LP-341: the creator link's code (`?trybe=`) on the page the round trip started from, and when
   * that page was opened, checked by `cleanTrybeClick()`. Carried from `start` to `result` so a new
   * account made after Google or Apple keeps it, with or without marketing consent. Never shown.
   */
  @Prop() trybeCode?: string;
  @Prop() trybeClickedAt?: string;
  /** LP-355: `bio` when that click came through a creator's bio link. */
  @Prop() trybeVia?: string;

  @Prop({ required: true, expires: 0 })
  expiresAt!: Date;
}
export const OAuthFlowSchema = SchemaFactory.createForClass(OAuthFlow);

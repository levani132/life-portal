import { IsBoolean, IsEmail, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class RegisterDto {
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(10, { message: 'Use at least 10 characters — this guards your financial data.' })
  @MaxLength(200)
  password!: string; // and `passwordProblem()`: at most 72 bytes, not common (issue #27)

  @IsString()
  @MinLength(1)
  @MaxLength(120)
  name!: string;

  @IsOptional()
  @IsString()
  inviteCode?: string;

  /**
   * The person ticked the box agreeing to the terms, privacy policy and rules, and to their
   * health information being stored. The web app always sends it; it is recorded with the date.
   */
  @IsOptional()
  @IsBoolean()
  agreed?: boolean;

  /** The person confirmed they are 16 or older (required). Named while the minimum was briefly 18. */
  @IsOptional()
  @IsBoolean()
  adult?: boolean;

  /**
   * LP-287: the Trybe visitor ID, when the browser has one (marketing consent given). Checked by
   * `cleanTrybeVid()` in the service; one that does not look right is dropped, never a refusal.
   */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  trybeVid?: string;

  /**
   * LP-331 / LP-341: the creator link's code (`?trybe=<code>`) and when it was clicked: from the
   * page's address with or without consent, or kept on the device under marketing consent.
   * Checked by `cleanTrybeClick()`; a wrong one is dropped, never a refusal.
   */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  trybeCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  trybeClickedAt?: string;

  /** LP-355: `bio` when the click came through a creator's bio link; anything else is dropped. */
  @IsOptional()
  @IsString()
  @MaxLength(8)
  trybeVia?: string;
}

/** LP-48: the code emailed by sign-up. */
export class ConfirmSignupDto {
  @IsEmail()
  email!: string;

  @IsString()
  @Matches(/^\d{6}$/, { message: 'The code is 6 digits.' })
  code!: string;

  /**
   * LP-287: the Trybe visitor ID, when the browser has one (marketing consent given). Checked by
   * `cleanTrybeVid()` in the service; one that does not look right is dropped, never a refusal.
   */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  trybeVid?: string;

  /**
   * LP-331 / LP-341: the creator link's code (`?trybe=<code>`) and when it was clicked: from the
   * page's address with or without consent, or kept on the device under marketing consent.
   * Checked by `cleanTrybeClick()`; a wrong one is dropped, never a refusal.
   */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  trybeCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  trybeClickedAt?: string;

  /** LP-355: `bio` when the click came through a creator's bio link; anything else is dropped. */
  @IsOptional()
  @IsString()
  @MaxLength(8)
  trybeVia?: string;
}

export class LoginDto {
  @IsEmail()
  email!: string;

  @IsString()
  @MinLength(1)
  password!: string;
}

export class RefreshDto {
  /** Absent when the web sends it as the `lp_refresh` cookie instead (issue #29). */
  @IsOptional()
  @IsString()
  @MinLength(1)
  refreshToken?: string;
}

export class ChangePasswordDto {
  @IsString()
  @MinLength(1)
  currentPassword!: string;

  @IsString()
  @MinLength(10)
  @MaxLength(200)
  newPassword!: string;
}

export class ForgotPasswordDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;
}

export class ResetTokenDto {
  @IsString()
  @MinLength(1)
  @MaxLength(200)
  token!: string;
}

export class ResetPasswordDto extends ResetTokenDto {
  @IsString()
  @MinLength(10)
  @MaxLength(200)
  password!: string;
}

/** Issue #28. Secrets the web app holds are base64url; nothing else is accepted. */
export class GoogleExchangeDto {
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{20,200}$/)
  code!: string;

  @IsString()
  @Matches(/^[A-Za-z0-9_-]{20,200}$/)
  binding!: string;
}

export class GoogleLinkPasswordDto {
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{20,200}$/)
  ticket!: string;

  @IsString()
  @Matches(/^[A-Za-z0-9_-]{20,200}$/)
  binding!: string;

  @IsString()
  @MinLength(1)
  @MaxLength(200)
  password!: string;
}

export class GoogleSignupDto {
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{20,200}$/)
  ticket!: string;

  @IsString()
  @Matches(/^[A-Za-z0-9_-]{20,200}$/)
  binding!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  inviteCode?: string;

  /** Owner, 2026-12-08: ticked on this step, like the sign-up form's two boxes (both required). */
  @IsOptional()
  @IsBoolean()
  agreed?: boolean;

  @IsOptional()
  @IsBoolean()
  adult?: boolean;

  /**
   * LP-287: the Trybe visitor ID, when the browser has one (marketing consent given). Checked by
   * `cleanTrybeVid()` in the service; one that does not look right is dropped, never a refusal.
   */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  trybeVid?: string;

  /**
   * LP-331 / LP-341: the creator link's code (`?trybe=<code>`) and when it was clicked: from the
   * page's address with or without consent, or kept on the device under marketing consent.
   * Checked by `cleanTrybeClick()`; a wrong one is dropped, never a refusal.
   */
  @IsOptional()
  @IsString()
  @MaxLength(64)
  trybeCode?: string;

  @IsOptional()
  @IsString()
  @MaxLength(40)
  trybeClickedAt?: string;

  /** LP-355: `bio` when the click came through a creator's bio link; anything else is dropped. */
  @IsOptional()
  @IsString()
  @MaxLength(8)
  trybeVia?: string;
}

/** Spec 039: why an account is suspended, for the reviewer's own record. */
export class SuspendDto {
  @IsOptional() @IsString() @MaxLength(200) reason?: string;
}

/** A temporary password the developer sets on request; the usual rules are checked in the service. */
export class AdminPasswordDto {
  @IsString() @MinLength(1) @MaxLength(128) password!: string;
}

/** LP-139: the iPhone app asks for a one-time nonce before Sign in with Apple. */
export class AppleNativeStartDto {
  /** SHA-256 hex of the binding secret the web view keeps, as for Google. */
  @IsString()
  @Matches(/^[a-f0-9]{64}$/)
  binding!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  returnTo?: string;
}

/** LP-139: what the iPhone's Sign in with Apple sheet answered. */
export class AppleNativeDto {
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{20,200}$/)
  nonce!: string;

  @IsString()
  @MaxLength(8000)
  identityToken!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  authorizationCode?: string;

  /** Apple sends the name only the first time, and only to the app: it is the person's own. */
  @IsOptional()
  @IsString()
  @MaxLength(80)
  name?: string;
}

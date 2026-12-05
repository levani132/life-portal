import { BillingModule } from '../billing/billing';
import { Body, Controller, Get, Header, HttpCode, Inject, Injectable, Ip, Logger, Module, Post, Req, Res } from '@nestjs/common';
import { InjectConnection } from '@nestjs/mongoose';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import type { Request, Response } from 'express';
import type { Connection } from 'mongoose';
import type { AccountExport, DeleteAccountRequest } from '@life-portal/shared-types';
import { AuthModule } from '../auth/auth.module';
import { CurrentUser, Public } from '../auth/current-user.decorator';
import { verifyAppleNotice } from '../auth/apple/apple-client';
import { SessionCookies } from '../auth/session-cookie';
import { CONFIG, type AppConfig } from '../config/configuration';
import { MailModule } from '../mail/mail.module';
import { ACCOUNT_STORE, AccountService, type AccountStore } from './account.service';
import { AsPerson } from '../auth/acting';

/** `AccountStore` on the real database, through the driver: no model, so no module is imported. */
@Injectable()
export class MongoAccountStore implements AccountStore {
  constructor(@InjectConnection() private readonly connection: Connection) {}

  find(collection: string, filter: Record<string, unknown>, limit = 0) {
    return this.connection.collection(collection).find(filter).limit(limit).toArray() as Promise<Record<string, unknown>[]>;
  }

  async deleteMany(collection: string, filter: Record<string, unknown>) {
    return (await this.connection.collection(collection).deleteMany(filter)).deletedCount;
  }

  async updateMany(collection: string, filter: Record<string, unknown>, update: Record<string, unknown>, arrayFilters?: Record<string, unknown>[]) {
    await this.connection.collection(collection).updateMany(filter, update, arrayFilters ? { arrayFilters } : undefined);
  }
}

export class DeleteAccountDto implements DeleteAccountRequest {
  @IsOptional() @IsString() @MaxLength(200) password?: string;
  @IsOptional() @IsString() @MaxLength(320) confirmEmail?: string;
}

@AsPerson()
@Controller('account')
export class AccountController {
  private readonly cookies: SessionCookies;

  constructor(
    private readonly accounts: AccountService,
    @Inject(CONFIG) config: AppConfig,
  ) {
    this.cookies = new SessionCookies(config.corsOrigins, config.refreshTokenTtlSeconds);
  }

  /** Everything the signed-in account owns, as one JSON file. */
  @Get('export')
  @Header('Cache-Control', 'no-store')
  export(@CurrentUser('userId') userId: string, @Ip() ip: string): Promise<AccountExport> {
    return this.accounts.export(userId, { ip });
  }

  /** Deletes the signed-in account for good. A POST, so the confirmation travels in a body. */
  @Post('delete')
  @HttpCode(200)
  async delete(
    @CurrentUser('userId') userId: string,
    @Body() dto: DeleteAccountDto,
    @Ip() ip: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const done = await this.accounts.delete(userId, dto, { ip });
    this.cookies.clear(req, res);
    return done;
  }
}

/**
 * LP-139: Apple's server-to-server notifications for Sign in with Apple (the endpoint set on the
 * App ID: `https://<api>/api/auth/apple/notifications`). Public, but only a notice Apple signed,
 * for one of our client ids, is acted on. Always answers 200 (Apple retries anything else; a
 * notice we cannot read is not worth a retry), and never says what it did.
 */
@AsPerson()
@Controller('auth/apple')
export class AppleNoticesController {
  private readonly logger = new Logger('AppleNotices');
  constructor(
    private readonly accounts: AccountService,
    @Inject(CONFIG) private readonly config: AppConfig,
  ) {}

  @Public()
  @Post('notifications')
  @HttpCode(200)
  async notice(@Body() body: { payload?: unknown }): Promise<void> {
    const apple = this.config.apple;
    if (!apple || typeof body?.payload !== 'string') return;
    try {
      const notice = await verifyAppleNotice(body.payload, { audiences: [apple.bundleId, ...(apple.web ? [apple.web.servicesId] : [])] });
      await this.accounts.appleNotice(notice);
    } catch (error) {
      this.logger.warn(`Apple notice not used: ${error instanceof Error ? error.message : 'error'}`);
    }
  }
}

@Module({
  imports: [AuthModule, MailModule, BillingModule],
  controllers: [AccountController, AppleNoticesController],
  providers: [AccountService, { provide: ACCOUNT_STORE, useClass: MongoAccountStore }],
  exports: [AccountService],
})
export class AccountModule {}

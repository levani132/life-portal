import { Body, Controller, Delete, Get, HttpCode, Ip, Post, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import type { SignInMethods } from '@life-portal/shared-types';
import { CurrentUser, Public } from '../current-user.decorator';
import { AppleNativeDto, AppleNativeStartDto } from '../dto/auth.dto';
import { AsPerson } from '../acting';
import { AppleAuthService } from './apple-auth.service';

/** Sign in with Apple (LP-139). See docs/modules/auth-and-dashboard.md. */
@AsPerson()
@Controller('auth/apple')
export class AppleController {
  constructor(private readonly apple: AppleAuthService) {}

  @Public()
  @Post('native/start')
  @HttpCode(200)
  nativeStart(@Body() dto: AppleNativeStartDto, @Ip() ip: string): Promise<{ nonce: string }> {
    return this.apple.nativeStart(dto, { ip });
  }

  /** The iPhone's answer. The one-time code is traded at `POST /auth/google/exchange`, as Google's is. */
  @Public()
  @Post('native')
  @HttpCode(200)
  native(@Body() dto: AppleNativeDto, @Ip() ip: string): Promise<{ code: string }> {
    return this.apple.native(dto, { ip });
  }

  /** Top-level navigation from the website or the Android app. Sends the browser to Apple. */
  @Public()
  @Get('start')
  async start(@Query() query: Record<string, unknown>, @Ip() ip: string, @Res() res: Response): Promise<void> {
    redirect(res, await this.apple.start({ binding: query['binding'], returnTo: query['returnTo'], app: query['app'], trybe: query['trybe'], trybeAt: query['trybeAt'], trybeVia: query['trybeVia'] }, { ip }), 302);
  }

  /** Apple's `form_post` return. Always answers with a redirect. */
  @Public()
  @Post('callback')
  async callback(@Body() body: Record<string, unknown>, @Ip() ip: string, @Res() res: Response): Promise<void> {
    redirect(res, await this.apple.callback(body ?? {}, { ip }), 303);
  }

  @Delete()
  unlink(@CurrentUser('userId') userId: string, @Ip() ip: string): Promise<SignInMethods> {
    return this.apple.unlink(userId, { ip });
  }
}

function redirect(res: Response, target: string, status: 302 | 303): void {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.redirect(status, target);
}

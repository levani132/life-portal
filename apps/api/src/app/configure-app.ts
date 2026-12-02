import { Logger, ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Request, Response, NextFunction } from 'express';
import type { AppConfig } from '../config/configuration';
import { McpOAuthService } from '../mcp/oauth.service';
import { healthValidationException } from '../nutrition/health-validation';
import { webProxyMiddleware } from './web-proxy';

/**
 * Everything `main.ts` does to the app between creating it and listening. Shared with the
 * integration tests (`integration/harness.ts`, issue #22) so they exercise the same prefix, body
 * parser, validation and CORS as production rather than a look-alike.
 */
export function configureApp(app: NestExpressApplication, config: AppConfig): void {
  app.setGlobalPrefix('api');
  // Render terminates TLS one proxy hop away, so `req.ip` must come from that hop's
  // X-Forwarded-For. Needed by the OAuth server and, since #27, by sign-in's per-IP rate limits:
  // without it every request would carry the proxy's address and share one limit. Never trust
  // more hops than really exist, or a client could choose its own IP.
  if (config.trustProxyHops > 0) app.getHttpAdapter().getInstance().set('trust proxy', config.trustProxyHops);
  // Issue #29: requests through the web app's own `/api` carry a proof and the visitor's address.
  app.use(webProxyMiddleware(config.webProxySecret, config.trustProxyHops));
  const oauth = app.get(McpOAuthService);
  if (oauth.enabled) app.use(oauth.router());

  // Trace only Health uploads; never log login bodies, credentials or health sample values.
  app.use((req: Request, res: Response, next: NextFunction) => {
    if (req.path === '/api/nutrition/health/upload') {
      const started = Date.now();
      Logger.log(
        `received path=${req.path} method=${req.method} contentType=${req.headers['content-type'] ?? 'missing'} bytes=${req.headers['content-length'] ?? 'unknown'} hasTicket=${!!req.headers['x-health-ticket']}`,
        'HealthUpload',
      );
      res.on('finish', () =>
        Logger.log(
          `completed status=${res.statusCode} durationMs=${Date.now() - started}`,
          'HealthUpload',
        ),
      );
    }
    next();
  });

  // Trace receipt before JSON parsing, so malformed Shortcut bodies also have a status log.
  app.useBodyParser('json', { limit: '2mb' });

  app.useGlobalPipes(
    new ValidationPipe({
      // `whitelist` plus `forbidNonWhitelisted` turn an unexpected field into a 400 rather
      // than silently dropping it, which catches renamed fields during refactors.
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      exceptionFactory: healthValidationException,
    }),
  );

  // LP-130: the iPhone and Android apps' pages come from the phone (`capacitor://localhost` on iOS,
  // `https://localhost` on Android) and call the API with a bearer token, never a cookie.
  app.enableCors({ origin: [...config.corsOrigins, ...NATIVE_APP_ORIGINS], credentials: true });
  app.enableShutdownHooks();
}

/** LP-130: the origins of the native apps' bundled pages. */
export const NATIVE_APP_ORIGINS = ['capacitor://localhost', 'https://localhost'];


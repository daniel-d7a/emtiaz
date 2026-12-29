import './instrument';
import { NestFactory } from '@nestjs/core';
import { ExpressAdapter } from '@nestjs/platform-express';
import type { INestApplication } from '@nestjs/common';
import { AppModule } from './app.module';
import { auth } from './auth/auth';
import { toNodeHandler } from 'better-auth/node';
import { json, urlencoded } from 'express';
import compression from 'compression';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import type { SerializedRequest } from 'pino-std-serializers';
import { logger, requestId } from './lib/logger';
import { LoginLockout, RedisLoginLockout, loginLockoutMiddleware } from './auth/login-lockout';
import { authAuditMiddleware } from './auth/auth-audit';
import { impersonationAuthMiddleware } from './auth/auth-impersonation.middleware';
import { impersonationContextMiddleware } from './auth/impersonation-context';
import { RedisService } from './modules/redis/redis.service';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { config } from './config/env';

const SENSITIVE_LOG_QUERY_PARAMS = new Set([
  'code',
  'state',
  'token',
  'access_token',
  'refresh_token',
]);

function stripSensitiveQueryParams(url: string): string {
  const qIndex = url.indexOf('?');
  if (qIndex === -1) return url;
  try {
    const parsed = new URL(url, 'http://localhost');
    let mutated = false;
    for (const key of [...parsed.searchParams.keys()]) {
      if (SENSITIVE_LOG_QUERY_PARAMS.has(key.toLowerCase())) {
        parsed.searchParams.delete(key);
        mutated = true;
      }
    }
    if (!mutated) return url;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return url.slice(0, qIndex);
  }
}

export async function createApp(): Promise<INestApplication> {
  const app = await NestFactory.create(
    AppModule,
    new ExpressAdapter(),
    { logger: config.env.NEST_LOG ? ['error', 'warn'] : false },
  );
  app.getHttpAdapter().getInstance().set('trust proxy', 1); // correct client IPs behind Caddy/nginx
  app.use(compression());
  app.use(
    pinoHttp({
      logger,
      genReqId: requestId,
      serializers: {
        req(req: SerializedRequest) {
          if (typeof req.url === 'string') {
            req.url = stripSensitiveQueryParams(req.url);
          }
          if (req.query && typeof req.query === 'object') {
            const sanitizedQuery = { ...req.query };
            for (const key of Object.keys(sanitizedQuery)) {
              if (SENSITIVE_LOG_QUERY_PARAMS.has(key.toLowerCase())) {
                sanitizedQuery[key] = '[redacted]';
              }
            }
            req.query = sanitizedQuery;
          }
          return req;
        },
      },
    }),
  );
  const docsEnabled = config.docsEnabled;
  app.use(
    docsEnabled
      ? helmet({
          contentSecurityPolicy: {
            directives: { 'script-src': ["'self'", "'unsafe-inline'"], 'style-src': ["'self'", "'unsafe-inline'"] },
          },
        })
      : helmet(),
  );
  app.enableCors({
    origin: config.trustedOrigins,
    credentials: true,
  });
  app.use(json({ limit: '2mb' }), urlencoded({ extended: true }));
  app.use(impersonationContextMiddleware());
  app.enableShutdownHooks();
  const redis = app.get(RedisService).getClient();
  const lockout = redis ? new RedisLoginLockout(redis) : new LoginLockout();
  app.use('/api/auth', authAuditMiddleware());
  app.use('/api/auth', loginLockoutMiddleware(lockout));
  app.use('/api/auth', impersonationAuthMiddleware());
  app.use('/api/auth', toNodeHandler(auth.handler));
  if (docsEnabled) {
    const config = new DocumentBuilder()
      .setTitle('Emtyaz LMS API')
      .setDescription('Contract for the web and mobile clients')
      .setVersion('1.0')
      .addBearerAuth()
      .build();
    SwaggerModule.setup('api/docs', app, SwaggerModule.createDocument(app, config));
  }
  await app.init();
  return app;
}

async function bootstrap() {
  const app = await createApp();
  await app.listen(config.port);
  logger.info(`Emtyaz LMS API running on http://localhost:${config.port}`);
}

if (require.main === module) {
  bootstrap();
}

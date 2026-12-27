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
import { logger, requestId } from './lib/logger';
import { LoginLockout, RedisLoginLockout, loginLockoutMiddleware } from './auth/login-lockout';
import { authAuditMiddleware } from './auth/auth-audit';
import { impersonationAuthMiddleware } from './auth/auth-impersonation.middleware';
import { impersonationContextMiddleware } from './auth/impersonation-context';
import { RedisService } from './modules/redis/redis.service';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { config } from './config/env';

export async function createApp(): Promise<INestApplication> {
  const app = await NestFactory.create(
    AppModule,
    new ExpressAdapter(),
    { logger: config.env.NEST_LOG ? ['error', 'warn'] : false },
  );
  app.getHttpAdapter().getInstance().set('trust proxy', 1); // correct client IPs behind Caddy/nginx
  app.use(compression());
  app.use(pinoHttp({ logger, genReqId: requestId }));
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

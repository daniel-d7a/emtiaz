import 'reflect-metadata';
import { Logger, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { SentryModule } from '@sentry/nestjs/setup';
import { GlobalExceptionFilter } from './lib/exception.filter';
import { AuthGuard } from './auth/auth.guard';
import { RolesGuard } from './auth/roles.guard';
import { TeacherEntitlementsGuard } from './auth/teacher-entitlements.guard';
import { AdminPermissionGuard } from './modules/admin/admin-permission.guard';
import { AppThrottlerGuard } from './auth/throttler.guard';
import { RedisThrottlerStorage } from './auth/redis-throttler.storage';
import { Redis } from 'ioredis';
import { OnboardingModule } from './modules/onboarding/onboarding.module';
import { StudentModule } from './modules/student/student.module';
import { TeacherModule } from './modules/teacher/teacher.module';
import { StorageModule } from './modules/storage/storage.module';
import { AdminModule } from './modules/admin/admin.module';
import { ParentModule } from './modules/parent/parent.module';
import { PublicModule } from './modules/public/public.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { AnalyticsModule } from './modules/analytics/analytics.module';
import { DatabaseLifecycle } from './db';
import { ConfigModule } from './config/config.module';
import { AppConfig } from './config/env';

@Module({
  imports: [
    ConfigModule,
    SentryModule.forRoot(),
    ThrottlerModule.forRootAsync({
      inject: [AppConfig],
      useFactory: (cfg: AppConfig) => {
        const throttlers = [{ ttl: 60_000, limit: 300 }];
        if (!cfg.env.REDIS_URL) return { throttlers };
        const redis = new Redis(cfg.env.REDIS_URL, { maxRetriesPerRequest: 1 });
        redis.on('error', (err) => new Logger('ThrottlerRedis').error(err.message));
        return { throttlers, storage: new RedisThrottlerStorage(redis) };
      },
    }),
    NotificationsModule,
    AnalyticsModule,
    OnboardingModule,
    StudentModule,
    TeacherModule,
    StorageModule,
    AdminModule,
    ParentModule,
    PublicModule,
  ],
  providers: [
    { provide: APP_FILTER, useClass: GlobalExceptionFilter },
    DatabaseLifecycle,
    { provide: APP_GUARD, useClass: AppThrottlerGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
    { provide: APP_GUARD, useClass: TeacherEntitlementsGuard },
    { provide: APP_GUARD, useClass: AdminPermissionGuard },
  ],
})
export class AppModule {}

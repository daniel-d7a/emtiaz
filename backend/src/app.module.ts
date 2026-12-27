import 'reflect-metadata';
import { Module } from '@nestjs/common';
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
import { RedisModule } from './modules/redis/redis.module';
import { RedisService } from './modules/redis/redis.service';
import { JobsModule } from './modules/jobs/jobs.module';
import { OnboardingModule } from './modules/onboarding/onboarding.module';
import { StudentModule } from './modules/student/student.module';
import { TeacherModule } from './modules/teacher/teacher.module';
import { StorageModule } from './modules/storage/storage.module';
import { AdminModule } from './modules/admin/admin.module';
import { ParentModule } from './modules/parent/parent.module';
import { PublicModule } from './modules/public/public.module';
import { NotificationsModule } from './modules/notifications/notifications.module';
import { AnalyticsModule } from './modules/analytics/analytics.module';
import { LiveSessionsModule } from './modules/live-sessions/live-sessions.module';
import { AdminMcpModule } from './modules/admin-mcp/admin-mcp.module';
import { QuestionBankModule } from './modules/question-bank/question-bank.module';
import { CertificatesModule } from './modules/certificates/certificates.module';
import { ReviewsModule } from './modules/reviews/reviews.module';
import { DatabaseLifecycle } from './db';
import { ConfigModule } from './config/config.module';

@Module({
  imports: [
    ConfigModule,
    RedisModule,
    JobsModule,
    SentryModule.forRoot(),
    ThrottlerModule.forRootAsync({
      inject: [RedisService],
      useFactory: (redisService: RedisService) => {
        const throttlers = [{ ttl: 60_000, limit: 300 }];
        const redis = redisService.getClient();
        if (!redis) return { throttlers };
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
    LiveSessionsModule,
    AdminMcpModule,
    QuestionBankModule,
    CertificatesModule,
    ReviewsModule,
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

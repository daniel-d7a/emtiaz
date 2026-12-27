import { forwardRef, Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { OnboardingModule } from '../onboarding/onboarding.module';
import { TeacherModule } from '../teacher/teacher.module';
import { AdminController } from './admin.controller';
import { AdminUsersController } from './admin-users.controller';
import { AdminContentController } from './admin-content.controller';
import { AdminBillingController } from './admin-billing.controller';
import { AdminAuditController } from './admin-audit.controller';
import { AdminImpersonationController } from './admin-impersonation.controller';
import { AdminService } from './admin.service';
import { AdminAuditService } from './admin-audit.service';
import { AdminImpersonationService } from './admin-impersonation.service';
import { AdminUsersService } from './admin-users.service';
import { AdminContentService } from './admin-content.service';
import { AdminBillingService } from './admin-billing.service';
import { AdminAnalyticsService } from './admin-analytics.service';
import { AuditInterceptor } from './audit.interceptor';

@Module({
  imports: [forwardRef(() => OnboardingModule), forwardRef(() => TeacherModule)],
  controllers: [
    AdminController,
    AdminUsersController,
    AdminContentController,
    AdminBillingController,
    AdminAuditController,
    AdminImpersonationController,
  ],
  providers: [
    AdminService,
    AdminAuditService,
    AdminImpersonationService,
    AdminUsersService,
    AdminContentService,
    AdminBillingService,
    AdminAnalyticsService,
    { provide: APP_INTERCEPTOR, useClass: AuditInterceptor },
  ],
  exports: [AdminService],
})
export class AdminModule {}

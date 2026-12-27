import { Body, Controller, Get, Param, Patch, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { Roles } from '../../auth/roles.decorator';
import { RequirePermission } from '../../lib/admin-permissions';
import {
  NotificationSettingsDto,
  UpdateTeacherFollowupDto,
  ZodBodyPipe,
} from '../../lib/schemas';
import { AuditAction } from './audit.interceptor';
import { AdminAnalyticsService } from './admin-analytics.service';
import { AdminContentService } from './admin-content.service';
import { AdminUsersService } from './admin-users.service';
import { NotificationSettingsService } from '../notifications/notification-settings.service';
import { NotificationsService } from '../notifications/notifications.service';
import { MonthlySummaryService } from '../notifications/monthly-summary.service';
import { effectiveAdminPermissions } from './admin-access';

@Controller()
export class AdminController {
  constructor(
    private readonly content: AdminContentService,
    private readonly usersService: AdminUsersService,
    private readonly analytics: AdminAnalyticsService,
    private readonly notificationSettings: NotificationSettingsService,
    private readonly notifications: NotificationsService,
    private readonly monthlySummary: MonthlySummaryService,
  ) {}

  @Get('api/admin/permissions')
  @Roles('ADMIN')
  permissions(@Req() req: Request) {
    return effectiveAdminPermissions(req.user!.id);
  }

  @Get('api/admin/overview')
  @Roles('ADMIN')
  @RequirePermission('overview')
  overview() {
    return this.content.overview();
  }

  @Get('api/admin/analytics/overview')
  @Roles('ADMIN')
  @RequirePermission('overview')
  analyticsOverview(
    @Query('days') days?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.analytics.overview({
      days: days ? Number(days) : undefined,
      from,
      to,
    });
  }

  @Get('api/admin/analytics/funnels')
  @Roles('ADMIN')
  @RequirePermission('overview')
  analyticsFunnels(
    @Query('days') days?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.analytics.funnels({
      days: days ? Number(days) : undefined,
      from,
      to,
    });
  }

  @Get('api/admin/analytics/activity')
  @Roles('ADMIN')
  @RequirePermission('overview')
  analyticsActivity(
    @Query('days') days?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.analytics.activity({
      days: days ? Number(days) : undefined,
      from,
      to,
    });
  }

  @Get('api/admin/analytics/landing')
  @Roles('ADMIN')
  @RequirePermission('overview')
  analyticsLanding(
    @Query('days') days?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.analytics.landingAttribution({
      days: days ? Number(days) : undefined,
      from,
      to,
    });
  }

  @Get('api/admin/analytics/teachers')
  @Roles('ADMIN')
  @RequirePermission('overview', 'teachers')
  async analyticsTeachers(
    @Query('filter') filter?: string,
    @Query('search') search?: string,
    @Query('days') days?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('export') exportFmt?: string,
    @Res({ passthrough: true }) res?: Response,
  ) {
    const query = {
      filter,
      search,
      days: days ? Number(days) : undefined,
      from,
      to,
      page,
      limit,
    };
    if (exportFmt === 'csv') {
      const csv = await this.analytics.teachersCsv(query);
      res?.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res?.setHeader('Content-Disposition', 'attachment; filename="teachers-usage.csv"');
      return csv;
    }
    return this.analytics.teachers(query, res);
  }

  @Patch('api/admin/analytics/teachers/:id/followup')
  @Roles('ADMIN')
  @RequirePermission('overview', 'teachers')
  analyticsUpdateFollowup(
    @Param('id') id: string,
    @Req() req: Request,
    @Body(new ZodBodyPipe(UpdateTeacherFollowupDto))
    dto: z.infer<typeof UpdateTeacherFollowupDto>,
  ) {
    return this.analytics.updateFollowup(id, req.user!.id, dto);
  }

  @Get('api/admin/notification-settings')
  @Roles('ADMIN')
  @RequirePermission('notifications', 'settings')
  getNotificationSettings() {
    return this.notificationSettings.get();
  }

  @Get('api/admin/notifications')
  @Roles('ADMIN')
  @RequirePermission('notifications')
  recentNotifications(@Query('limit') limit?: string) {
    return this.notifications.recent(Number(limit) || 50);
  }

  @Post('api/admin/notifications/monthly-summary')
  @Roles('ADMIN')
  @RequirePermission('notifications')
  sendMonthlySummary() {
    return this.monthlySummary.run();
  }

  @Patch('api/admin/notification-settings')
  @Roles('ADMIN')
  @RequirePermission('notifications', 'settings')
  @AuditAction({ action: 'settings.notifications', targetType: 'settings', staticTargetId: 'global' })
  async updateNotificationSettings(
    @Body(new ZodBodyPipe(NotificationSettingsDto))
    dto: z.infer<typeof NotificationSettingsDto>,
  ) {
    const updated = await this.notificationSettings.update(dto);
    await this.usersService.invalidateAllEntitlementsCache();
    return updated;
  }
}

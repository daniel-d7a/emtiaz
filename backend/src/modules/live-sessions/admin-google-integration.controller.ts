import { Controller, Delete, Get, Logger, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Public } from '../../auth/public.decorator';
import { Roles } from '../../auth/roles.decorator';
import { RequirePermission } from '../../lib/admin-permissions';
import { config } from '../../config/env';
import { AuditAction } from '../admin/audit.interceptor';
import { GoogleOAuthService } from './google-oauth.service';

@Controller()
export class AdminGoogleIntegrationController {
  private readonly logger = new Logger(AdminGoogleIntegrationController.name);

  constructor(private readonly googleOAuth: GoogleOAuthService) {}

  @Get('api/admin/integrations/google')
  @Roles('ADMIN')
  @RequirePermission('settings')
  getStatus() {
    return this.googleOAuth.getStatus();
  }

  @Post('api/admin/integrations/google/connect')
  @Roles('ADMIN')
  @RequirePermission('settings')
  @AuditAction({
    action: 'settings.google.connect',
    targetType: 'integration',
    staticTargetId: 'google',
  })
  connect(@Req() req: Request) {
    return this.googleOAuth.createAuthorizationUrl(req.user!.id);
  }

  @Public()
  @Get('api/admin/integrations/google/callback')
  async callback(
    @Query('code') code: string | undefined,
    @Query('state') state: string | undefined,
    @Query('error') error: string | undefined,
    @Res() res: Response,
  ) {
    const baseUrl = (config.trustedOrigins[0] ?? config.appUrl).replace(/\/$/, '');
    try {
      await this.googleOAuth.handleCallback({ code, state, error });
      res.redirect(302, `${baseUrl}/admin/settings?tab=integrations&google=connected`);
    } catch (err) {
      this.logger.warn(
        `Google OAuth callback failed: ${err instanceof Error ? err.message : 'unknown error'}`,
      );
      res.redirect(302, `${baseUrl}/admin/settings?tab=integrations&google=error`);
    }
  }

  @Post('api/admin/integrations/google/probe')
  @Roles('ADMIN')
  @RequirePermission('settings')
  @AuditAction({
    action: 'settings.google.probe',
    targetType: 'integration',
    staticTargetId: 'google',
  })
  probe() {
    return this.googleOAuth.probeConnection();
  }

  @Delete('api/admin/integrations/google')
  @Roles('ADMIN')
  @RequirePermission('settings')
  @AuditAction({
    action: 'settings.google.disconnect',
    targetType: 'integration',
    staticTargetId: 'google',
  })
  disconnect() {
    return this.googleOAuth.disconnect();
  }
}

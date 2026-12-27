import { Controller, HttpCode, HttpStatus, Param, Post, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Roles } from '../../auth/roles.decorator';
import { RequirePermission } from '../../lib/admin-permissions';
import { SkipAutoAudit } from './audit.interceptor';
import { AdminImpersonationService } from './admin-impersonation.service';

@Controller()
export class AdminImpersonationController {
  constructor(private readonly impersonation: AdminImpersonationService) {}

  @Post('api/admin/teachers/:teacherId/impersonate')
  @Roles('ADMIN')
  @RequirePermission('teachers')
  @SkipAutoAudit()
  @HttpCode(HttpStatus.OK)
  startImpersonation(
    @Param('teacherId') teacherId: string,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    return this.impersonation.startImpersonation(req, res, teacherId);
  }

  @Post('api/admin/impersonation/stop')
  @Roles('TEACHER', 'ADMIN', 'STUDENT', 'PARENT')
  @SkipAutoAudit()
  @HttpCode(HttpStatus.OK)
  stopImpersonation(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.impersonation.stopImpersonation(req, res);
  }
}

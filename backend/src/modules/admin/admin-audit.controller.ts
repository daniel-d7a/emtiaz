import { Body, Controller, Get, Param, Patch, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { Roles } from '../../auth/roles.decorator';
import { RequirePermission } from '../../lib/admin-permissions';
import { AdminRoleAssignDto, AdminRoleDto, AdminRoleUpdateDto, ZodBodyPipe } from '../../lib/schemas';
import { AdminAuditService } from './admin-audit.service';

@Controller()
export class AdminAuditController {
  constructor(private readonly auditService: AdminAuditService) {}

  @Get('api/admin/audit')
  @Roles('ADMIN')
  @RequirePermission('audit')
  auditLog(
    @Query('limit') limit?: string,
    @Query('page') page?: string,
    @Query('action') action?: string,
    @Query('actorId') actorId?: string,
    @Query('userId') userId?: string,
    @Query('category') category?: string,
    @Query('actor') actor?: string,
    @Query('target') target?: string,
    @Query('actorRole') actorRole?: string,
    @Query('endpoint') endpoint?: string,
    @Query('responseType') responseType?: string,
    @Res({ passthrough: true }) res?: Response,
  ) {
    return this.auditService.listAudit(
      Number(limit) || 100,
      {
        action,
        actorId,
        userId,
        category,
        actor,
        target,
        actorRole,
        endpoint,
        responseType,
        page,
      },
      res,
    );
  }

  @Get('api/admin/errors/tail')
  @Roles('ADMIN')
  @RequirePermission('audit')
  errorTail() {
    return this.auditService.errorTail();
  }

  @Get('api/admin/roles')
  @Roles('ADMIN')
  @RequirePermission('roles')
  roles(
    @Query() q: { page?: string; limit?: string },
    @Res({ passthrough: true }) res?: Response,
  ) {
    return this.auditService.listAdminRoles(q, res);
  }

  @Post('api/admin/roles')
  @Roles('ADMIN')
  @RequirePermission('roles')
  async createRole(
    @Req() req: Request,
    @Body(new ZodBodyPipe(AdminRoleDto)) dto: z.infer<typeof AdminRoleDto>,
  ) {
    const role = await this.auditService.createAdminRole(dto.name, dto.permissions);
    await this.auditService.audit(req.user!.id, 'role.create', 'admin_role', role.id, dto);
    return role;
  }

  @Patch('api/admin/roles/:roleId')
  @Roles('ADMIN')
  @RequirePermission('roles')
  async updateRole(
    @Req() req: Request,
    @Param('roleId') roleId: string,
    @Body(new ZodBodyPipe(AdminRoleUpdateDto)) dto: z.infer<typeof AdminRoleUpdateDto>,
  ) {
    const role = await this.auditService.updateAdminRole(roleId, dto);
    await this.auditService.audit(req.user!.id, 'role.update', 'admin_role', roleId, dto);
    return role;
  }

  @Get('api/admin/admins')
  @Roles('ADMIN')
  @RequirePermission('roles')
  admins(
    @Query() q: { page?: string; limit?: string },
    @Res({ passthrough: true }) res?: Response,
  ) {
    return this.auditService.listAdmins(q, res);
  }

  @Patch('api/admin/admins/:userId/role')
  @Roles('ADMIN')
  @RequirePermission('roles')
  async assignAdminRole(
    @Req() req: Request,
    @Param('userId') userId: string,
    @Body(new ZodBodyPipe(AdminRoleAssignDto)) dto: z.infer<typeof AdminRoleAssignDto>,
  ) {
    const user = await this.auditService.setAdminRole(userId, dto.roleId);
    await this.auditService.audit(req.user!.id, 'role.assign', 'user', userId, dto);
    return user;
  }
}

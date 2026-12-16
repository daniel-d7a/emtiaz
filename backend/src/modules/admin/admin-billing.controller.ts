import { Body, Controller, Get, Param, Patch, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { Roles } from '../../auth/roles.decorator';
import { RequirePermission } from '../../lib/admin-permissions';
import {
  AdminAssignSubscriptionDto,
  AdminCreatePlanDto,
  AdminCreatePromoCodeDto,
  AdminGrantGiftDto,
  AdminUpdatePlanDto,
  AdminUpdatePromoCodeDto,
  ZodBodyPipe,
} from '../../lib/schemas';
import { AdminAuditService } from './admin-audit.service';
import { AdminBillingService } from './admin-billing.service';

@Controller()
export class AdminBillingController {
  constructor(
    private readonly billing: AdminBillingService,
    private readonly auditService: AdminAuditService,
  ) {}

  // ---------- Plans ----------

  @Get('api/admin/plans')
  @Roles('ADMIN')
  @RequirePermission('settings')
  listPlans() {
    return this.billing.listPlans();
  }

  @Post('api/admin/plans')
  @Roles('ADMIN')
  @RequirePermission('settings')
  async createPlan(
    @Req() req: Request,
    @Body(new ZodBodyPipe(AdminCreatePlanDto)) dto: z.infer<typeof AdminCreatePlanDto>,
  ) {
    const plan = await this.billing.createPlan(dto);
    await this.auditService.audit(req.user!.id, 'plan.create', 'plan', plan.id, dto);
    return plan;
  }

  @Patch('api/admin/plans/:id')
  @Roles('ADMIN')
  @RequirePermission('settings')
  async updatePlan(
    @Req() req: Request,
    @Param('id') id: string,
    @Body(new ZodBodyPipe(AdminUpdatePlanDto)) dto: z.infer<typeof AdminUpdatePlanDto>,
  ) {
    const plan = await this.billing.updatePlan(id, dto);
    await this.auditService.audit(req.user!.id, 'plan.update', 'plan', plan.id, dto);
    return plan;
  }

  // ---------- Promo Codes ----------

  @Get('api/admin/promo-codes')
  @Roles('ADMIN')
  @RequirePermission('settings')
  listPromoCodes(
    @Query() q: { page?: string; limit?: string },
    @Res({ passthrough: true }) res?: Response,
  ) {
    return this.billing.listPromoCodes(q, res);
  }

  @Post('api/admin/promo-codes')
  @Roles('ADMIN')
  @RequirePermission('settings')
  async createPromoCode(
    @Req() req: Request,
    @Body(new ZodBodyPipe(AdminCreatePromoCodeDto))
    dto: z.infer<typeof AdminCreatePromoCodeDto>,
  ) {
    const promo = await this.billing.createPromoCode(dto);
    await this.auditService.audit(
      req.user!.id,
      'promo_code.create',
      'promo_code',
      promo.id,
      dto,
    );
    return promo;
  }

  @Patch('api/admin/promo-codes/:id')
  @Roles('ADMIN')
  @RequirePermission('settings')
  async updatePromoCode(
    @Req() req: Request,
    @Param('id') id: string,
    @Body(new ZodBodyPipe(AdminUpdatePromoCodeDto))
    dto: z.infer<typeof AdminUpdatePromoCodeDto>,
  ) {
    const promo = await this.billing.updatePromoCode(id, dto);
    await this.auditService.audit(
      req.user!.id,
      'promo_code.update',
      'promo_code',
      promo.id,
      dto,
    );
    return promo;
  }

  // ---------- Teacher Entitlements & Drawer ----------

  @Get('api/admin/teachers/:id/entitlements')
  @Roles('ADMIN')
  @RequirePermission('teachers')
  getTeacherEntitlements(@Param('id') id: string) {
    return this.billing.getTeacherEntitlements(id);
  }

  @Post('api/admin/teachers/:id/subscription')
  @Roles('ADMIN')
  @RequirePermission('teachers')
  assignTeacherSubscription(
    @Req() req: Request,
    @Param('id') id: string,
    @Body(new ZodBodyPipe(AdminAssignSubscriptionDto))
    dto: z.infer<typeof AdminAssignSubscriptionDto>,
  ) {
    return this.billing.assignTeacherSubscription(id, dto, req.user!.id);
  }

  @Post('api/admin/teachers/:id/gift')
  @Roles('ADMIN')
  @RequirePermission('teachers')
  grantTeacherGift(
    @Req() req: Request,
    @Param('id') id: string,
    @Body(new ZodBodyPipe(AdminGrantGiftDto))
    dto: z.infer<typeof AdminGrantGiftDto>,
  ) {
    return this.billing.grantTeacherGift(id, dto, req.user!.id);
  }
}

import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Req,
  UnauthorizedException,
} from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import type { Request } from 'express';
import { z } from 'zod';
import { Public } from '../../auth/public.decorator';
import { Roles } from '../../auth/roles.decorator';
import { config } from '../../config/env';
import { logger } from '../../lib/logger';
import {
  CreateTelegramChannelLinkDto,
  UpdateTeacherNotificationRulesDto,
  ZodBodyPipe,
} from '../../lib/schemas';
import { NotificationDispatcherService } from './notification-dispatcher.service';
import { TelegramService, type TelegramWebhookUpdate } from './telegram.service';

@Controller()
export class TelegramController {
  constructor(
    private readonly telegram: TelegramService,
    private readonly dispatcher: NotificationDispatcherService,
  ) {}

  @Get('api/notifications/telegram/status')
  @Roles('TEACHER', 'STUDENT', 'PARENT', 'ADMIN')
  status(@Req() req: Request) {
    return this.telegram.getUserStatus(req.user!.id);
  }

  @Post('api/notifications/telegram/connect-link')
  @Roles('TEACHER', 'STUDENT', 'PARENT', 'ADMIN')
  connectLink(@Req() req: Request) {
    return this.telegram.createUserConnectLink(req.user!.id);
  }

  @Post('api/notifications/telegram/test')
  @Roles('TEACHER', 'STUDENT', 'PARENT', 'ADMIN')
  testUser(@Req() req: Request) {
    return this.telegram.sendUserTestMessage(req.user!.id);
  }

  @Delete('api/notifications/telegram/disconnect')
  @Roles('TEACHER', 'STUDENT', 'PARENT', 'ADMIN')
  disconnectUser(@Req() req: Request) {
    return this.telegram.disconnectUser(req.user!.id);
  }

  @Get('api/teacher/notifications/rules')
  @Roles('TEACHER')
  getTeacherRules(@Req() req: Request) {
    return this.dispatcher.getTeacherRules(req.user!.id);
  }

  @Put('api/teacher/notifications/rules')
  @Roles('TEACHER')
  updateTeacherRules(
    @Req() req: Request,
    @Body(new ZodBodyPipe(UpdateTeacherNotificationRulesDto))
    dto: z.infer<typeof UpdateTeacherNotificationRulesDto>,
  ) {
    return this.dispatcher.updateTeacherRules(req.user!.id, dto.rules);
  }

  @Get('api/teacher/notifications/telegram/targets')
  @Roles('TEACHER')
  listTargets(@Req() req: Request) {
    return this.telegram.listTeacherTargets(req.user!.id);
  }

  @Post('api/teacher/notifications/telegram/channel-link')
  @Roles('TEACHER')
  createChannelLink(
    @Req() req: Request,
    @Body(new ZodBodyPipe(CreateTelegramChannelLinkDto))
    dto: z.infer<typeof CreateTelegramChannelLinkDto>,
  ) {
    return this.telegram.createChannelLink(req.user!.id, dto.groupId);
  }

  @Post('api/teacher/notifications/telegram/targets/:id/test')
  @Roles('TEACHER')
  testTarget(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    return this.telegram.sendTargetTestMessage(req.user!.id, id);
  }

  @Delete('api/teacher/notifications/telegram/targets/:id')
  @Roles('TEACHER')
  disconnectTarget(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    return this.telegram.disconnectTarget(req.user!.id, id);
  }

  @Public()
  @Post('api/public/telegram/webhook')
  @HttpCode(HttpStatus.OK)
  async webhook(
    @Headers('x-telegram-bot-api-secret-token') secretHeader: string | undefined,
    @Body() body: TelegramWebhookUpdate,
  ) {
    const expectedSecret = config.env.TELEGRAM_WEBHOOK_SECRET;
    if (!expectedSecret) {
      if (config.isTelegramConfigured || config.env.NODE_ENV === 'production') {
        logger.warn('Rejected Telegram webhook: TELEGRAM_WEBHOOK_SECRET is not configured');
        throw new UnauthorizedException('Telegram webhook secret is not configured');
      }
    } else {
      const provided = typeof secretHeader === 'string' ? Buffer.from(secretHeader, 'utf8') : null;
      const expected = Buffer.from(expectedSecret, 'utf8');
      if (!provided || provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
        logger.warn('Rejected Telegram webhook: missing or invalid x-telegram-bot-api-secret-token header');
        throw new UnauthorizedException('Invalid Telegram webhook secret');
      }
    }
    return this.telegram.handleWebhookUpdate(body ?? {});
  }
}

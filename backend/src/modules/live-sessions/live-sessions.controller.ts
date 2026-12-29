import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { Roles } from '../../auth/roles.decorator';
import {
  CreateLiveSessionDto,
  UpdateLiveSessionDto,
  ZodBodyPipe,
} from '../../lib/schemas';
import { LiveSessionsService } from './live-sessions.service';

@Controller()
export class LiveSessionsController {
  constructor(private readonly liveSessions: LiveSessionsService) {}

  // ---------- Teacher endpoints ----------

  @Get('api/teacher/groups/:groupId/live-sessions/next-slot')
  @Roles('TEACHER')
  getNextSlot(
    @Req() req: Request,
    @Param('groupId') groupId: string,
    @Query('teacherTimezone') teacherTimezone?: string,
  ) {
    return this.liveSessions.getNextSlot(req.user!.id, groupId, teacherTimezone);
  }

  @Get('api/teacher/groups/:groupId/live-sessions')
  @Roles('TEACHER')
  listGroupSessions(@Req() req: Request, @Param('groupId') groupId: string) {
    return this.liveSessions.listGroupSessions(req.user!.id, groupId);
  }

  @Post('api/teacher/groups/:groupId/live-sessions')
  @Roles('TEACHER')
  createSession(
    @Req() req: Request,
    @Param('groupId') groupId: string,
    @Body(new ZodBodyPipe(CreateLiveSessionDto))
    dto: z.infer<typeof CreateLiveSessionDto>,
  ) {
    return this.liveSessions.createSession(req.user!.id, groupId, dto);
  }

  @Patch('api/teacher/live-sessions/:sessionId')
  @Roles('TEACHER')
  updateSession(
    @Req() req: Request,
    @Param('sessionId') sessionId: string,
    @Body(new ZodBodyPipe(UpdateLiveSessionDto))
    dto: z.infer<typeof UpdateLiveSessionDto>,
  ) {
    return this.liveSessions.updateSession(req.user!.id, sessionId, dto);
  }

  @Delete('api/teacher/live-sessions/:sessionId')
  @Roles('TEACHER')
  deleteSession(@Req() req: Request, @Param('sessionId') sessionId: string) {
    return this.liveSessions.deleteSession(req.user!.id, sessionId);
  }

  @Get('api/teacher/live-sessions/:sessionId/joins')
  @Roles('TEACHER')
  getSessionJoins(@Req() req: Request, @Param('sessionId') sessionId: string) {
    return this.liveSessions.getSessionJoins(req.user!.id, sessionId);
  }

  // ---------- Student endpoints ----------

  @Get('api/student/live-sessions')
  @Roles('STUDENT')
  listStudentSessions(
    @Req() req: Request,
    @Query('groupId') groupId?: string,
  ) {
    return this.liveSessions.listStudentSessions(req.user!.id, groupId);
  }

  @Post('api/student/live-sessions/:sessionId/join')
  @HttpCode(HttpStatus.OK)
  @Roles('STUDENT')
  joinSession(@Req() req: Request, @Param('sessionId') sessionId: string) {
    return this.liveSessions.joinSession(req.user!.id, sessionId);
  }
}

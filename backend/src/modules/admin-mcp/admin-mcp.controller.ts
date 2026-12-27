import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { Public } from '../../auth/public.decorator';
import {
  AdminMcpCreateCourseDto,
  AdminMcpCreateExamDto,
  AdminMcpCreateGroupDto,
  AdminMcpCreateTeacherDto,
  AdminMcpEnrollStudentDto,
  AdminMcpPublishTeacherDto,
  QuizImageUploadDto,
  ZodBodyPipe,
} from '../../lib/schemas';
import { AuditAction } from '../admin/audit.interceptor';
import { AdminMcpAuthGuard } from './admin-mcp.guard';
import { AdminMcpService } from './admin-mcp.service';

@Controller('api/admin/mcp')
@Public()
@UseGuards(AdminMcpAuthGuard)
export class AdminMcpController {
  constructor(private readonly mcp: AdminMcpService) {}

  @Get('teachers')
  listTeachers(
    @Query('search') search?: string,
    @Query('limit') limit?: string,
  ) {
    return this.mcp.listTeachers({ search, limit });
  }

  @Get('teachers/:id/summary')
  getTeacherSummary(@Param('id') id: string) {
    return this.mcp.getTeacherSummary(id);
  }

  @Post('teachers')
  @AuditAction({
    action: 'mcp.teacher.create',
    targetType: 'user',
    targetIdBodyField: 'phoneNumber',
  })
  createTeacherAndProfile(
    @Req() req: Request,
    @Body(new ZodBodyPipe(AdminMcpCreateTeacherDto))
    dto: z.infer<typeof AdminMcpCreateTeacherDto>,
  ) {
    return this.mcp.createTeacherAndProfile(dto, req.user?.id ?? null);
  }

  @Post('teachers/:id/login-link')
  @AuditAction({
    action: 'mcp.teacher.login_link',
    targetType: 'user',
    targetIdParam: 'id',
  })
  generateTeacherLoginLink(@Req() req: Request, @Param('id') id: string) {
    return this.mcp.generateTeacherLoginLink(id, req.user?.id ?? null);
  }

  @Patch('teachers/:id/publish')
  @AuditAction({
    action: 'mcp.teacher.publish',
    targetType: 'user',
    targetIdParam: 'id',
  })
  publishTeacherPage(
    @Param('id') id: string,
    @Body(new ZodBodyPipe(AdminMcpPublishTeacherDto))
    dto: z.infer<typeof AdminMcpPublishTeacherDto>,
  ) {
    return this.mcp.publishTeacherPage(id, dto);
  }

  @Post('teachers/:id/courses')
  @AuditAction({
    action: 'mcp.course.create',
    targetType: 'user',
    targetIdParam: 'id',
  })
  createCourseAndLessons(
    @Param('id') id: string,
    @Body(new ZodBodyPipe(AdminMcpCreateCourseDto))
    dto: z.infer<typeof AdminMcpCreateCourseDto>,
  ) {
    return this.mcp.createCourseAndLessons(id, dto);
  }

  @Post('teachers/:id/groups')
  @AuditAction({
    action: 'mcp.group.create',
    targetType: 'user',
    targetIdParam: 'id',
  })
  createGroup(
    @Param('id') id: string,
    @Body(new ZodBodyPipe(AdminMcpCreateGroupDto))
    dto: z.infer<typeof AdminMcpCreateGroupDto>,
  ) {
    return this.mcp.createGroup(id, dto);
  }

  @Post('teachers/:id/quiz-image')
  @AuditAction({
    action: 'mcp.quiz_image.presign',
    targetType: 'user',
    targetIdParam: 'id',
  })
  createQuizImageUpload(
    @Param('id') id: string,
    @Body(new ZodBodyPipe(QuizImageUploadDto))
    dto: z.infer<typeof QuizImageUploadDto>,
  ) {
    return this.mcp.createQuizImageUpload(id, dto);
  }

  @Post('teachers/:id/exams')
  @AuditAction({
    action: 'mcp.exam.create',
    targetType: 'user',
    targetIdParam: 'id',
  })
  createExamWithQuestions(
    @Param('id') id: string,
    @Body(new ZodBodyPipe(AdminMcpCreateExamDto))
    dto: z.infer<typeof AdminMcpCreateExamDto>,
  ) {
    return this.mcp.createExamWithQuestions(id, dto);
  }

  @Post('groups/:groupId/enroll')
  @AuditAction({
    action: 'mcp.group.enroll',
    targetType: 'group',
    targetIdParam: 'groupId',
  })
  enrollStudentInGroup(
    @Param('groupId') groupId: string,
    @Body(new ZodBodyPipe(AdminMcpEnrollStudentDto))
    dto: z.infer<typeof AdminMcpEnrollStudentDto>,
  ) {
    return this.mcp.enrollStudentInGroup(groupId, dto);
  }
}

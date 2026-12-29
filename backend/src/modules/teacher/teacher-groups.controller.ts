import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { Roles } from '../../auth/roles.decorator';
import {
  AddGroupDto,
  AnnounceDto,
  BulkStudentsDto,
  CreateEntryCodeDto,
  CreateGroupLessonDto,
  SearchStudentsDto,
  SetLessonAccessDto,
  ToGroupDto,
  UpdateGroupDto,
  UpdateGroupLessonDto,
  ZodBodyPipe,
} from '../../lib/schemas';
import { TeacherGroupsService } from './teacher-groups.service';

@Controller()
export class TeacherGroupsController {
  constructor(private readonly groups: TeacherGroupsService) {}

  @Post('api/teacher/courses/:courseId/groups')
  @Roles('TEACHER')
  addGroup(
    @Req() req: Request,
    @Param('courseId') courseId: string,
    @Body(new ZodBodyPipe(AddGroupDto))
    dto: z.infer<typeof AddGroupDto>,
  ) {
    return this.groups.addGroup(req.user!, courseId, dto);
  }

  @Patch('api/teacher/groups/:groupId')
  @Roles('TEACHER')
  updateGroup(
    @Req() req: Request,
    @Param('groupId') groupId: string,
    @Body(new ZodBodyPipe(UpdateGroupDto))
    dto: z.infer<typeof UpdateGroupDto>,
  ) {
    return this.groups.updateGroup(req.user!, groupId, dto);
  }

  @Get('api/teacher/groups/:groupId/entry-codes')
  @Roles('TEACHER')
  entryCodes(@Req() req: Request, @Param('groupId') groupId: string) {
    return this.groups.entryCodes(req.user!, groupId);
  }

  @Get('api/teacher/groups/:groupId/entry-codes/:codeId/usages')
  @Roles('TEACHER')
  entryCodeUsages(
    @Req() req: Request,
    @Param('groupId') groupId: string,
    @Param('codeId', ParseUUIDPipe) codeId: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('q') q?: string,
  ) {
    const parsedPage = Math.max(1, parseInt(page ?? '1', 10) || 1);
    const parsedLimit = Math.min(100, Math.max(1, parseInt(limit ?? '20', 10) || 20));
    return this.groups.entryCodeUsages(req.user!, groupId, codeId, {
      page: parsedPage,
      limit: parsedLimit,
      q,
    });
  }

  @Post('api/teacher/groups/:groupId/entry-codes')
  @Roles('TEACHER')
  createEntryCode(
    @Req() req: Request,
    @Param('groupId') groupId: string,
    @Body(new ZodBodyPipe(CreateEntryCodeDto))
    dto: z.infer<typeof CreateEntryCodeDto>,
  ) {
    return this.groups.createEntryCode(req.user!, groupId, dto.maxUses);
  }

  @Get('api/teacher/groups/:groupId/pacing')
  @Roles('TEACHER')
  pacing(@Req() req: Request, @Param('groupId') groupId: string) {
    return this.groups.groupPacing(req.user!, groupId);
  }

  @Post('api/teacher/groups/:groupId/lessons')
  @Roles('TEACHER')
  createGroupLesson(
    @Req() req: Request,
    @Param('groupId') groupId: string,
    @Body(new ZodBodyPipe(CreateGroupLessonDto))
    dto: z.infer<typeof CreateGroupLessonDto>,
  ) {
    return this.groups.createGroupLesson(req.user!, groupId, dto);
  }

  @Patch('api/teacher/groups/:groupId/lessons/:lessonId')
  @Roles('TEACHER')
  updateGroupLesson(
    @Req() req: Request,
    @Param('groupId') groupId: string,
    @Param('lessonId') lessonId: string,
    @Body(new ZodBodyPipe(UpdateGroupLessonDto))
    dto: z.infer<typeof UpdateGroupLessonDto>,
  ) {
    return this.groups.updateGroupLesson(req.user!, groupId, lessonId, dto);
  }

  @Delete('api/teacher/groups/:groupId/lessons/:lessonId')
  @Roles('TEACHER')
  deleteGroupLesson(
    @Req() req: Request,
    @Param('groupId') groupId: string,
    @Param('lessonId') lessonId: string,
  ) {
    return this.groups.deleteGroupLesson(req.user!, groupId, lessonId);
  }

  @Patch('api/teacher/groups/:groupId/lessons/:lessonId/access')
  @Roles('TEACHER')
  setAccess(
    @Req() req: Request,
    @Param('groupId') groupId: string,
    @Param('lessonId') lessonId: string,
    @Body(new ZodBodyPipe(SetLessonAccessDto))
    dto: z.infer<typeof SetLessonAccessDto>,
  ) {
    return this.groups.setLessonAccess(req.user!, groupId, lessonId, dto);
  }

  @Patch('api/teacher/groups/:groupId/quizzes/:quizId/visibility')
  @Roles('TEACHER')
  setQuizVisibility(
    @Req() req: Request,
    @Param('groupId') groupId: string,
    @Param('quizId') quizId: string,
    @Body(new ZodBodyPipe(z.object({ isHidden: z.boolean() })))
    dto: { isHidden: boolean },
  ) {
    return this.groups.setQuizVisibility(req.user!, groupId, quizId, dto.isHidden);
  }

  @Get('api/teacher/students/search')
  @Roles('TEACHER')
  searchStudents(
    @Query(new ZodBodyPipe(SearchStudentsDto))
    dto: z.infer<typeof SearchStudentsDto>,
  ) {
    return this.groups.searchStudents(dto.phone);
  }

  @Get('api/teacher/groups/:groupId/roster')
  @Roles('TEACHER')
  roster(@Req() req: Request, @Param('groupId') groupId: string) {
    return this.groups.groupRoster(req.user!, groupId);
  }

  @Post('api/teacher/groups/:groupId/announce')
  @Roles('TEACHER')
  announce(
    @Req() req: Request,
    @Param('groupId') groupId: string,
    @Body(new ZodBodyPipe(AnnounceDto))
    dto: z.infer<typeof AnnounceDto>,
  ) {
    return this.groups.announce(req.user!, groupId, dto.message);
  }

  @Post('api/teacher/groups/:groupId/roster/bulk')
  @Roles('TEACHER')
  bulkAdd(
    @Req() req: Request,
    @Param('groupId') groupId: string,
    @Body(new ZodBodyPipe(BulkStudentsDto))
    dto: z.infer<typeof BulkStudentsDto>,
  ) {
    return this.groups.bulkAddStudents(req.user!, groupId, dto.students);
  }

  @Post('api/teacher/groups/:groupId/students/:studentId/move')
  @Roles('TEACHER')
  moveStudent(
    @Req() req: Request,
    @Param('groupId') groupId: string,
    @Param('studentId') studentId: string,
    @Body(new ZodBodyPipe(ToGroupDto))
    dto: z.infer<typeof ToGroupDto>,
  ) {
    return this.groups.moveStudent(req.user!, studentId, groupId, dto.toGroupId);
  }

  @Delete('api/teacher/groups/:groupId/students/:studentId')
  @Roles('TEACHER')
  removeStudent(
    @Req() req: Request,
    @Param('groupId') groupId: string,
    @Param('studentId') studentId: string,
  ) {
    return this.groups.removeStudent(req.user!, groupId, studentId);
  }
}

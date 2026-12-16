import { Body, Controller, Delete, Get, Param, Post, Put, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { Roles } from '../../auth/roles.decorator';
import { AddColumnDto, GradeCellDto, SetAttendanceDto, ZodBodyPipe } from '../../lib/schemas';
import { TeacherGradebookService } from './teacher-gradebook.service';

@Controller()
export class TeacherGradebookController {
  constructor(private readonly gradebookService: TeacherGradebookService) {}

  @Get('api/teacher/groups/:groupId/stats')
  @Roles('TEACHER')
  groupStats(@Req() req: Request, @Param('groupId') groupId: string) {
    return this.gradebookService.groupStats(req.user!, groupId);
  }

  @Get('api/teacher/groups/:groupId/lessons/:lessonId/attendance')
  @Roles('TEACHER')
  getAttendance(
    @Req() req: Request,
    @Param('groupId') groupId: string,
    @Param('lessonId') lessonId: string,
  ) {
    return this.gradebookService.getAttendance(req.user!, groupId, lessonId);
  }

  @Put('api/teacher/groups/:groupId/lessons/:lessonId/attendance')
  @Roles('TEACHER')
  setAttendance(
    @Req() req: Request,
    @Param('groupId') groupId: string,
    @Param('lessonId') lessonId: string,
    @Body(new ZodBodyPipe(SetAttendanceDto))
    dto: z.infer<typeof SetAttendanceDto>,
  ) {
    return this.gradebookService.setAttendance(req.user!, groupId, lessonId, dto.records);
  }

  @Get('api/teacher/groups/:groupId/gradebook')
  @Roles('TEACHER')
  gradebook(@Req() req: Request, @Param('groupId') groupId: string) {
    return this.gradebookService.gradebook(req.user!, groupId);
  }

  @Post('api/teacher/groups/:groupId/gradebook/columns')
  @Roles('TEACHER')
  addColumn(
    @Req() req: Request,
    @Param('groupId') groupId: string,
    @Body(new ZodBodyPipe(AddColumnDto))
    dto: z.infer<typeof AddColumnDto>,
  ) {
    return this.gradebookService.addGradeColumn(req.user!, groupId, dto);
  }

  @Delete('api/teacher/groups/:groupId/gradebook/columns/:columnId')
  @Roles('TEACHER')
  deleteColumn(
    @Req() req: Request,
    @Param('groupId') groupId: string,
    @Param('columnId') columnId: string,
  ) {
    return this.gradebookService.deleteGradeColumn(req.user!, groupId, columnId);
  }

  @Put('api/teacher/groups/:groupId/gradebook/cell')
  @Roles('TEACHER')
  setCell(
    @Req() req: Request,
    @Param('groupId') groupId: string,
    @Body(new ZodBodyPipe(GradeCellDto))
    dto: z.infer<typeof GradeCellDto>,
  ) {
    return this.gradebookService.setGradeCell(
      req.user!,
      groupId,
      dto.columnId,
      dto.studentId,
      dto.score,
      dto.note,
    );
  }
}

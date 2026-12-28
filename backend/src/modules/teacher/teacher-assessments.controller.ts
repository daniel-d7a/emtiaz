import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { Roles } from '../../auth/roles.decorator';
import {
  CreateHomeworkDto,
  CreateQuizDto,
  GradeHomeworkSubmissionDto,
  GradeQuizAttemptDto,
  MoveQuizDto,
  QuizSubmissionsQueryDto,
  SetGroupHomeworkAccessDto,
  UpdateHomeworkDto,
  UpsertQuizDto,
  ZodBodyPipe,
} from '../../lib/schemas';
import { TeacherAssessmentsService } from './teacher-assessments.service';

@Controller()
export class TeacherAssessmentsController {
  constructor(private readonly assessments: TeacherAssessmentsService) {}

  // ---------- Homework ----------

  @Post('api/teacher/lessons/:lessonId/homework')
  @Roles('TEACHER')
  createHomework(
    @Req() req: Request,
    @Param('lessonId') lessonId: string,
    @Body(new ZodBodyPipe(CreateHomeworkDto))
    dto: z.infer<typeof CreateHomeworkDto>,
  ) {
    return this.assessments.createHomework(req.user!, lessonId, dto);
  }

  @Get('api/teacher/lessons/:lessonId/homework')
  @Roles('TEACHER')
  getLessonHomework(
    @Req() req: Request,
    @Param('lessonId') lessonId: string,
    @Query('groupId') groupId?: string,
  ) {
    return this.assessments.getLessonHomework(req.user!, lessonId, groupId);
  }

  @Patch('api/teacher/homework/:id')
  @Roles('TEACHER')
  updateHomework(
    @Req() req: Request,
    @Param('id') id: string,
    @Body(new ZodBodyPipe(UpdateHomeworkDto))
    dto: z.infer<typeof UpdateHomeworkDto>,
  ) {
    return this.assessments.updateHomework(req.user!, id, dto);
  }

  @Delete('api/teacher/homework/:id')
  @Roles('TEACHER')
  deleteHomework(@Req() req: Request, @Param('id') id: string) {
    return this.assessments.deleteHomework(req.user!, id);
  }

  @Put('api/teacher/groups/:groupId/homework/:homeworkId/access')
  @Roles('TEACHER')
  setGroupHomeworkAccess(
    @Req() req: Request,
    @Param('groupId') groupId: string,
    @Param('homeworkId') homeworkId: string,
    @Body(new ZodBodyPipe(SetGroupHomeworkAccessDto))
    dto: z.infer<typeof SetGroupHomeworkAccessDto>,
  ) {
    return this.assessments.setGroupHomeworkAccess(req.user!, groupId, homeworkId, dto);
  }

  @Get('api/teacher/groups/:groupId/homework/:homeworkId/submissions')
  @Roles('TEACHER')
  getHomeworkSubmissions(
    @Req() req: Request,
    @Param('groupId') groupId: string,
    @Param('homeworkId') homeworkId: string,
  ) {
    return this.assessments.getHomeworkSubmissions(req.user!, groupId, homeworkId);
  }

  @Post('api/teacher/groups/:groupId/homework/:homeworkId/submissions/:studentId/grade')
  @Roles('TEACHER')
  gradeHomeworkSubmission(
    @Req() req: Request,
    @Param('groupId') groupId: string,
    @Param('homeworkId') homeworkId: string,
    @Param('studentId') studentId: string,
    @Body(new ZodBodyPipe(GradeHomeworkSubmissionDto))
    dto: z.infer<typeof GradeHomeworkSubmissionDto>,
  ) {
    return this.assessments.gradeHomeworkSubmission(
      req.user!,
      groupId,
      homeworkId,
      studentId,
      dto,
    );
  }

  // ---------- Quizzes ----------

  @Post('api/teacher/lessons/:lessonId/quiz')
  @Roles('TEACHER')
  upsertQuiz(
    @Req() req: Request,
    @Param('lessonId') lessonId: string,
    @Body(new ZodBodyPipe(UpsertQuizDto))
    dto: z.infer<typeof UpsertQuizDto>,
  ) {
    return this.assessments.upsertQuiz(req.user!, lessonId, dto);
  }

  @Post('api/teacher/modules/:moduleId/quiz')
  @Roles('TEACHER')
  upsertModuleQuiz(
    @Req() req: Request,
    @Param('moduleId') moduleId: string,
    @Body(new ZodBodyPipe(UpsertQuizDto))
    dto: z.infer<typeof UpsertQuizDto>,
  ) {
    return this.assessments.upsertModuleQuiz(req.user!, moduleId, dto);
  }

  @Post('api/teacher/courses/:courseId/quiz')
  @Roles('TEACHER')
  upsertCourseQuiz(
    @Req() req: Request,
    @Param('courseId') courseId: string,
    @Body(new ZodBodyPipe(UpsertQuizDto))
    dto: z.infer<typeof UpsertQuizDto>,
  ) {
    return this.assessments.upsertCourseQuiz(req.user!, courseId, dto);
  }

  @Post('api/teacher/courses/:courseId/quizzes')
  @Roles('TEACHER')
  createQuiz(
    @Req() req: Request,
    @Param('courseId') courseId: string,
    @Body(new ZodBodyPipe(CreateQuizDto))
    dto: z.infer<typeof CreateQuizDto>,
  ) {
    return this.assessments.createQuiz(req.user!, courseId, dto);
  }

  @Put('api/teacher/quizzes/:quizId')
  @Roles('TEACHER')
  updateQuiz(
    @Req() req: Request,
    @Param('quizId') quizId: string,
    @Body(new ZodBodyPipe(UpsertQuizDto))
    dto: z.infer<typeof UpsertQuizDto>,
  ) {
    return this.assessments.updateQuiz(req.user!, quizId, dto);
  }

  @Delete('api/teacher/quizzes/:quizId')
  @Roles('TEACHER')
  deleteQuiz(@Req() req: Request, @Param('quizId') quizId: string) {
    return this.assessments.deleteQuiz(req.user!, quizId);
  }

  @Put('api/teacher/quizzes/:quizId/move')
  @Roles('TEACHER')
  moveQuiz(
    @Req() req: Request,
    @Param('quizId') quizId: string,
    @Body(new ZodBodyPipe(MoveQuizDto)) dto: z.infer<typeof MoveQuizDto>,
  ) {
    return this.assessments.moveQuiz(req.user!, quizId, dto.direction);
  }

  @Get('api/teacher/groups/:groupId/quizzes/:quizId/submissions')
  @Roles('TEACHER')
  quizSubmissions(
    @Req() req: Request,
    @Param('groupId') groupId: string,
    @Param('quizId') quizId: string,
    @Query(new ZodBodyPipe(QuizSubmissionsQueryDto))
    query: z.infer<typeof QuizSubmissionsQueryDto>,
  ) {
    return this.assessments.quizSubmissions(req.user!, groupId, quizId, query.studentId);
  }

  @Put('api/teacher/quiz-attempts/:attemptId/grade')
  @Roles('TEACHER')
  gradeQuizAttempt(
    @Req() req: Request,
    @Param('attemptId') attemptId: string,
    @Body(new ZodBodyPipe(GradeQuizAttemptDto))
    dto: z.infer<typeof GradeQuizAttemptDto>,
  ) {
    return this.assessments.gradeQuizAttempt(req.user!, attemptId, dto.grades);
  }
}

import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { z } from 'zod';
import { Roles } from '../../auth/roles.decorator';
import {
  CreateTeacherReviewDto,
  ModerateTeacherReviewDto,
  SubmitStudentReviewDto,
  ZodBodyPipe,
} from '../../lib/schemas';
import { ReviewsService } from './reviews.service';

@Controller()
export class ReviewsController {
  constructor(private readonly reviews: ReviewsService) {}

  @Get('api/teacher/reviews')
  @Roles('TEACHER')
  listTeacherReviews(
    @Req() req: Request,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
  ) {
    const parsedPage = Math.max(1, parseInt(page ?? '1', 10) || 1);
    const parsedLimit = Math.min(50, Math.max(1, parseInt(limit ?? '10', 10) || 10));
    return this.reviews.listTeacherReviews(req.user!.id, parsedPage, parsedLimit);
  }

  @Post('api/teacher/reviews')
  @Roles('TEACHER')
  createTeacherReview(
    @Req() req: Request,
    @Body(new ZodBodyPipe(CreateTeacherReviewDto))
    dto: z.infer<typeof CreateTeacherReviewDto>,
  ) {
    return this.reviews.createTeacherAddedReview(req.user!.id, dto);
  }

  @Patch('api/teacher/reviews/:id')
  @Roles('TEACHER')
  moderateTeacherReview(
    @Req() req: Request,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodBodyPipe(ModerateTeacherReviewDto))
    dto: z.infer<typeof ModerateTeacherReviewDto>,
  ) {
    return this.reviews.moderateReview(req.user!.id, id, dto.status);
  }

  @Delete('api/teacher/reviews/:id')
  @Roles('TEACHER')
  deleteTeacherReview(@Req() req: Request, @Param('id', ParseUUIDPipe) id: string) {
    return this.reviews.deleteReview(req.user!.id, id);
  }

  @Get('api/student/reviewable-teachers')
  @Roles('STUDENT')
  listReviewableTeachers(@Req() req: Request) {
    return this.reviews.listReviewableTeachersForStudent(req.user!.id);
  }

  @Post('api/student/teachers/:teacherId/reviews')
  @Roles('STUDENT')
  submitStudentReview(
    @Req() req: Request,
    @Param('teacherId') teacherId: string,
    @Body(new ZodBodyPipe(SubmitStudentReviewDto))
    dto: z.infer<typeof SubmitStudentReviewDto>,
  ) {
    return this.reviews.submitReview(req.user!.id, 'STUDENT', teacherId, dto);
  }

  @Post('api/parent/teachers/:teacherId/reviews')
  @Roles('PARENT')
  submitParentReview(
    @Req() req: Request,
    @Param('teacherId') teacherId: string,
    @Body(new ZodBodyPipe(SubmitStudentReviewDto))
    dto: z.infer<typeof SubmitStudentReviewDto>,
  ) {
    return this.reviews.submitReview(req.user!.id, 'PARENT', teacherId, dto);
  }
}

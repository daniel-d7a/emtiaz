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
  AddLessonDto,
  AddModuleDto,
  CreateCourseDto,
  IdListDto,
  RedeemCodeDto,
  RedeemCodeSchema,
  ReorderModuleItemsDto,
  UpdateCourseDto,
  UpdateLessonDto,
  UpdateModuleDto,
  ZodBodyPipe,
} from '../../lib/schemas';
import { TeacherCoursesService } from './teacher-courses.service';
import { TeacherEntitlementsService } from './teacher-entitlements.service';

@Controller()
export class TeacherController {
  constructor(
    private readonly coursesService: TeacherCoursesService,
    private readonly entitlements: TeacherEntitlementsService,
  ) {}

  @Get('api/teacher/entitlements')
  @Roles('TEACHER')
  getEntitlements(@Req() req: Request) {
    return this.entitlements.getEntitlements(req.user!.id);
  }

  @Post('api/teacher/entitlements/redeem-code')
  @Roles('TEACHER')
  redeemCode(
    @Req() req: Request,
    @Body(new ZodBodyPipe(RedeemCodeSchema)) dto: RedeemCodeDto,
  ) {
    return this.entitlements.redeemCode(req.user!.id, dto.code);
  }

  @Post('api/teacher/entitlements/gifts/:id/activate')
  @Roles('TEACHER')
  activateGift(@Req() req: Request, @Param('id') id: string) {
    return this.entitlements.activateSavedGift(req.user!.id, id);
  }

  @Delete('api/teacher/entitlements/gifts/:id')
  @Roles('TEACHER')
  deleteGift(@Req() req: Request, @Param('id') id: string) {
    return this.entitlements.deleteSavedGift(req.user!.id, id);
  }

  // ---------- Courses & curriculum ----------

  @Get('api/teacher/stats')
  @Roles('TEACHER')
  stats(@Req() req: Request) {
    return this.coursesService.homeStats(req.user!.id);
  }

  @Get('api/teacher/grades')
  @Roles('TEACHER')
  grades(@Req() req: Request, @Query('country') country?: string) {
    return this.coursesService.listGrades(req.user!.id, country);
  }

  @Get('api/teacher/courses')
  @Roles('TEACHER')
  courses(@Req() req: Request) {
    return this.coursesService.listCourses(req.user!.id);
  }

  @Post('api/teacher/courses')
  @Roles('TEACHER')
  createCourse(
    @Req() req: Request,
    @Body(new ZodBodyPipe(CreateCourseDto))
    dto: z.infer<typeof CreateCourseDto>,
  ) {
    return this.coursesService.createCourse(req.user!.id, dto);
  }

  @Patch('api/teacher/courses/:courseId')
  @Roles('TEACHER')
  updateCourse(
    @Req() req: Request,
    @Param('courseId') courseId: string,
    @Body(new ZodBodyPipe(UpdateCourseDto))
    dto: z.infer<typeof UpdateCourseDto>,
  ) {
    return this.coursesService.updateCourse(req.user!, courseId, dto);
  }

  @Get('api/teacher/courses/:courseId/curriculum')
  @Roles('TEACHER')
  curriculum(@Req() req: Request, @Param('courseId') courseId: string) {
    return this.coursesService.getCourseCurriculumFor(req.user!, courseId);
  }

  @Post('api/teacher/courses/:courseId/modules')
  @Roles('TEACHER')
  addModule(
    @Req() req: Request,
    @Param('courseId') courseId: string,
    @Body(new ZodBodyPipe(AddModuleDto))
    dto: z.infer<typeof AddModuleDto>,
  ) {
    return this.coursesService.addModule(req.user!, courseId, dto.title);
  }

  @Put('api/teacher/courses/:courseId/modules/reorder')
  @Roles('TEACHER')
  reorderModules(
    @Req() req: Request,
    @Param('courseId') courseId: string,
    @Body(new ZodBodyPipe(IdListDto))
    dto: z.infer<typeof IdListDto>,
  ) {
    return this.coursesService.reorderModules(req.user!, courseId, dto.moduleIds);
  }

  @Patch('api/teacher/modules/:moduleId')
  @Roles('TEACHER')
  updateModule(
    @Req() req: Request,
    @Param('moduleId') moduleId: string,
    @Body(new ZodBodyPipe(UpdateModuleDto))
    dto: z.infer<typeof UpdateModuleDto>,
  ) {
    return this.coursesService.updateModule(req.user!, moduleId, dto);
  }

  @Post('api/teacher/modules/:moduleId/lessons')
  @Roles('TEACHER')
  addLesson(
    @Req() req: Request,
    @Param('moduleId') moduleId: string,
    @Body(new ZodBodyPipe(AddLessonDto))
    dto: z.infer<typeof AddLessonDto>,
  ) {
    return this.coursesService.addLesson(req.user!, moduleId, dto);
  }

  @Patch('api/teacher/lessons/:lessonId')
  @Roles('TEACHER')
  updateLesson(
    @Req() req: Request,
    @Param('lessonId') lessonId: string,
    @Body(new ZodBodyPipe(UpdateLessonDto))
    dto: z.infer<typeof UpdateLessonDto>,
  ) {
    return this.coursesService.updateLesson(req.user!, lessonId, dto);
  }

  @Put('api/teacher/modules/:moduleId/items/reorder')
  @Roles('TEACHER')
  reorderModuleItems(
    @Req() req: Request,
    @Param('moduleId') moduleId: string,
    @Body(new ZodBodyPipe(ReorderModuleItemsDto))
    dto: z.infer<typeof ReorderModuleItemsDto>,
  ) {
    return this.coursesService.reorderModuleItems(req.user!, moduleId, dto.items);
  }

  @Delete('api/teacher/modules/:moduleId')
  @Roles('TEACHER')
  deleteModule(@Req() req: Request, @Param('moduleId') moduleId: string) {
    return this.coursesService.deleteModule(req.user!, moduleId);
  }

  @Delete('api/teacher/lessons/:lessonId')
  @Roles('TEACHER')
  deleteLesson(@Req() req: Request, @Param('lessonId') lessonId: string) {
    return this.coursesService.deleteLesson(req.user!, lessonId);
  }
}

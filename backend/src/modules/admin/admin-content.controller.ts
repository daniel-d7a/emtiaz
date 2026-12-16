import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { Roles } from '../../auth/roles.decorator';
import { RequirePermission } from '../../lib/admin-permissions';
import {
  AdminCreateCourseDto,
  AdminUpdateCourseDto,
  CategoryCreateDto,
  CategoryUpdateDto,
  GradeCreateDto,
  GradeUpdateDto,
  TaxonomyCreateDto,
  TaxonomyUpdateDto,
  ZodBodyPipe,
} from '../../lib/schemas';
import { AuditAction } from './audit.interceptor';
import { AdminAuditService } from './admin-audit.service';
import { AdminContentService } from './admin-content.service';

@Controller()
export class AdminContentController {
  constructor(
    private readonly content: AdminContentService,
    private readonly auditService: AdminAuditService,
  ) {}

  @Get('api/admin/courses')
  @Roles('ADMIN')
  @RequirePermission('courses')
  courses(
    @Query()
    q: {
      name?: string;
      courseType?: 'ACADEMIC' | 'GENERAL';
      gradeId?: string;
      categoryId?: string;
      teacherId?: string;
      deleted?: string;
      page?: string;
      limit?: string;
    },
    @Res({ passthrough: true }) res?: Response,
  ) {
    return this.content.listCourses(q, res);
  }

  @Post('api/admin/courses')
  @Roles('ADMIN')
  @RequirePermission('courses')
  async createCourse(
    @Req() req: Request,
    @Body(new ZodBodyPipe(AdminCreateCourseDto))
    dto: z.infer<typeof AdminCreateCourseDto>,
  ) {
    const course = await this.content.createCourse(dto);
    await this.auditService.audit(req.user!.id, 'course.create', 'course', course.id);
    return course;
  }

  @Patch('api/admin/courses/:courseId')
  @Roles('ADMIN')
  @RequirePermission('courses')
  @AuditAction({ action: 'course.update', targetType: 'course', targetIdParam: 'courseId' })
  updateCourse(
    @Param('courseId') courseId: string,
    @Body(new ZodBodyPipe(AdminUpdateCourseDto))
    dto: z.infer<typeof AdminUpdateCourseDto>,
  ) {
    return this.content.updateCourse(courseId, dto);
  }

  @Delete('api/admin/courses/:courseId')
  @Roles('ADMIN')
  @RequirePermission('courses')
  @AuditAction({ action: 'course.delete', targetType: 'course', targetIdParam: 'courseId' })
  deleteCourse(@Param('courseId') courseId: string) {
    return this.content.deleteCourse(courseId);
  }

  @Post('api/admin/courses/:courseId/restore')
  @Roles('ADMIN')
  @RequirePermission('courses')
  @AuditAction({ action: 'course.restore', targetType: 'course', targetIdParam: 'courseId' })
  restoreCourse(@Param('courseId') courseId: string) {
    return this.content.restoreCourse(courseId);
  }

  @Get('api/admin/groups')
  @Roles('ADMIN')
  @RequirePermission('courses', 'students')
  groups(
    @Query() q: { deleted?: string; courseId?: string; page?: string; limit?: string },
    @Res({ passthrough: true }) res?: Response,
  ) {
    return this.content.listGroups(q, res);
  }

  @Delete('api/admin/groups/:groupId')
  @Roles('ADMIN')
  @RequirePermission('courses')
  @AuditAction({ action: 'group.delete', targetType: 'group', targetIdParam: 'groupId' })
  deleteGroup(@Param('groupId') groupId: string) {
    return this.content.deleteGroup(groupId);
  }

  @Post('api/admin/groups/:groupId/restore')
  @Roles('ADMIN')
  @RequirePermission('courses')
  @AuditAction({ action: 'group.restore', targetType: 'group', targetIdParam: 'groupId' })
  restoreGroup(@Param('groupId') groupId: string) {
    return this.content.restoreGroup(groupId);
  }

  // ---------- Taxonomy ----------

  @Get(['api/admin/taxonomy/grades', 'api/admin/grades'])
  @Roles('ADMIN', 'TEACHER', 'STUDENT')
  grades(@Query('country') country?: string) {
    return this.content.listGrades(country);
  }

  @Post(['api/admin/taxonomy/grades', 'api/admin/grades'])
  @Roles('ADMIN')
  @RequirePermission('taxonomy')
  createGrade(@Body(new ZodBodyPipe(GradeCreateDto)) dto: z.infer<typeof GradeCreateDto>) {
    return this.content.createGrade(dto);
  }

  @Put(['api/admin/taxonomy/grades/:id', 'api/admin/grades/:id'])
  @Roles('ADMIN')
  @RequirePermission('taxonomy')
  updateGrade(
    @Param('id') id: string,
    @Body(new ZodBodyPipe(GradeUpdateDto))
    dto: z.infer<typeof GradeUpdateDto>,
  ) {
    return this.content.updateGrade(id, dto);
  }

  @Patch(['api/admin/taxonomy/grades/:id', 'api/admin/grades/:id'])
  @Roles('ADMIN')
  @RequirePermission('taxonomy')
  patchGrade(
    @Param('id') id: string,
    @Body(new ZodBodyPipe(GradeUpdateDto))
    dto: z.infer<typeof GradeUpdateDto>,
  ) {
    return this.content.updateGrade(id, dto);
  }

  @Delete(['api/admin/taxonomy/grades/:id', 'api/admin/grades/:id'])
  @Roles('ADMIN')
  @RequirePermission('taxonomy')
  deleteGrade(@Param('id') id: string) {
    return this.content.deleteGrade(id);
  }

  @Get('api/admin/taxonomy/semesters')
  @Roles('ADMIN', 'TEACHER', 'STUDENT')
  semesters() {
    return this.content.listSemesters();
  }

  @Post('api/admin/taxonomy/semesters')
  @Roles('ADMIN')
  @RequirePermission('taxonomy')
  createSemester(@Body(new ZodBodyPipe(TaxonomyCreateDto)) dto: z.infer<typeof TaxonomyCreateDto>) {
    return this.content.createSemester(dto.name, dto.displayOrder);
  }

  @Put('api/admin/taxonomy/semesters/:id')
  @Roles('ADMIN')
  @RequirePermission('taxonomy')
  updateSemester(
    @Param('id') id: string,
    @Body(new ZodBodyPipe(TaxonomyUpdateDto))
    dto: z.infer<typeof TaxonomyUpdateDto>,
  ) {
    return this.content.updateSemester(id, dto);
  }

  @Delete('api/admin/taxonomy/semesters/:id')
  @Roles('ADMIN')
  @RequirePermission('taxonomy')
  deleteSemester(@Param('id') id: string) {
    return this.content.deleteSemester(id);
  }

  @Get(['api/admin/taxonomy/categories', 'api/admin/categories'])
  @Roles('ADMIN', 'TEACHER', 'STUDENT')
  categories() {
    return this.content.listCategories();
  }

  @Post(['api/admin/taxonomy/categories', 'api/admin/categories'])
  @Roles('ADMIN')
  @RequirePermission('taxonomy')
  createCategory(@Body(new ZodBodyPipe(CategoryCreateDto)) dto: z.infer<typeof CategoryCreateDto>) {
    return this.content.createCategory(dto);
  }

  @Put(['api/admin/taxonomy/categories/:id', 'api/admin/categories/:id'])
  @Roles('ADMIN')
  @RequirePermission('taxonomy')
  updateCategory(
    @Param('id') id: string,
    @Body(new ZodBodyPipe(CategoryUpdateDto))
    dto: z.infer<typeof CategoryUpdateDto>,
  ) {
    return this.content.updateCategory(id, dto);
  }

  @Patch(['api/admin/taxonomy/categories/:id', 'api/admin/categories/:id'])
  @Roles('ADMIN')
  @RequirePermission('taxonomy')
  patchCategory(
    @Param('id') id: string,
    @Body(new ZodBodyPipe(CategoryUpdateDto))
    dto: z.infer<typeof CategoryUpdateDto>,
  ) {
    return this.content.updateCategory(id, dto);
  }

  @Delete(['api/admin/taxonomy/categories/:id', 'api/admin/categories/:id'])
  @Roles('ADMIN')
  @RequirePermission('taxonomy')
  deleteCategory(@Param('id') id: string) {
    return this.content.deleteCategory(id);
  }
}

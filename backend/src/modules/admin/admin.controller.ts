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
  Res,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { Roles } from '../../auth/roles.decorator';
import { RequirePermission } from '../../lib/admin-permissions';
import {
  AdminAssignSubscriptionDto,
  AdminCreateCourseDto,
  AdminCreatePlanDto,
  AdminCreatePromoCodeDto,
  AdminEnrollDto,
  AdminGrantGiftDto,
  AdminMoveStudentDto,
  AdminParentLinkDto,
  AdminRoleAssignDto,
  AdminRoleDto,
  AdminRoleUpdateDto,
  AdminUpdateCourseDto,
  AdminUpdatePlanDto,
  AdminUpdatePromoCodeDto,
  CategoryCreateDto,
  CategoryUpdateDto,
  CreateParentDto,
  CreateStudentDto,
  CreateTeacherDto,
  GradeCreateDto,
  GradeUpdateDto,
  NotificationSettingsDto,
  ResetUserPasswordDto,
  SetUserStatusDto,
  TaxonomyCreateDto,
  TaxonomyUpdateDto,
  UpdateParentDto,
  UpdateStudentDto,
  UpdateTeacherDto,
  UpdateTeacherFollowupDto,
  ZodBodyPipe,
} from '../../lib/schemas';
import { z } from 'zod';
import { AdminService } from './admin.service';
import { AuditAction } from './audit.interceptor';
import { AdminAnalyticsService } from './admin-analytics.service';
import { NotificationSettingsService } from '../notifications/notification-settings.service';
import { NotificationsService } from '../notifications/notifications.service';
import { MonthlySummaryService } from '../notifications/monthly-summary.service';
import { OnboardingService } from '../onboarding/onboarding.service';
import { effectiveAdminPermissions } from './admin-access';

@Controller()
export class AdminController {
  constructor(
    private admin: AdminService,
    private analytics: AdminAnalyticsService,
    private notificationSettings: NotificationSettingsService,
    private notifications: NotificationsService,
    private monthlySummary: MonthlySummaryService,
    private onboarding: OnboardingService,
  ) {}

  @Get('api/admin/permissions')
  @Roles('ADMIN')
  permissions(@Req() req: Request) {
    return effectiveAdminPermissions(req.user!.id);
  }

  @Get('api/admin/overview')
  @Roles('ADMIN')
  @RequirePermission('overview')
  overview() {
    return this.admin.overview();
  }

  @Get('api/admin/analytics/overview')
  @Roles('ADMIN')
  @RequirePermission('overview')
  analyticsOverview(
    @Query('days') days?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.analytics.overview({
      days: days ? Number(days) : undefined,
      from,
      to,
    });
  }

  @Get('api/admin/analytics/funnels')
  @Roles('ADMIN')
  @RequirePermission('overview')
  analyticsFunnels(
    @Query('days') days?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.analytics.funnels({
      days: days ? Number(days) : undefined,
      from,
      to,
    });
  }

  @Get('api/admin/analytics/activity')
  @Roles('ADMIN')
  @RequirePermission('overview')
  analyticsActivity(
    @Query('days') days?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.analytics.activity({
      days: days ? Number(days) : undefined,
      from,
      to,
    });
  }

  @Get('api/admin/analytics/teachers')
  @Roles('ADMIN')
  @RequirePermission('overview', 'teachers')
  async analyticsTeachers(
    @Query('filter') filter?: string,
    @Query('search') search?: string,
    @Query('days') days?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('page') page?: string,
    @Query('limit') limit?: string,
    @Query('export') exportFmt?: string,
    @Res({ passthrough: true }) res?: Response,
  ) {
    const query = {
      filter,
      search,
      days: days ? Number(days) : undefined,
      from,
      to,
      page,
      limit,
    };
    if (exportFmt === 'csv') {
      const csv = await this.analytics.teachersCsv(query);
      res?.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res?.setHeader('Content-Disposition', 'attachment; filename="teachers-usage.csv"');
      return csv;
    }
    return this.analytics.teachers(query, res);
  }

  @Patch('api/admin/analytics/teachers/:id/followup')
  @Roles('ADMIN')
  @RequirePermission('overview', 'teachers')
  analyticsUpdateFollowup(
    @Param('id') id: string,
    @Req() req: Request,
    @Body(new ZodBodyPipe(UpdateTeacherFollowupDto))
    dto: z.infer<typeof UpdateTeacherFollowupDto>,
  ) {
    return this.analytics.updateFollowup(id, req.user!.id, dto);
  }

  @Get('api/admin/teachers')
  @Roles('ADMIN')
  @RequirePermission('teachers', 'courses')
  teachers(
    @Query()
    q: {
      status?: 'ACTIVE' | 'SUSPENDED';
      search?: string;
      name?: string;
      phone?: string;
      subjectId?: string;
      deleted?: string;
      page?: string;
      limit?: string;
    },
    @Res({ passthrough: true }) res?: Response,
  ) {
    return this.admin.listTeachers(q, res);
  }

  @Post('api/admin/teachers')
  @Roles('ADMIN')
  @RequirePermission('teachers')
  async createTeacher(
    @Req() req: Request,
    @Body(new ZodBodyPipe(CreateTeacherDto)) dto: z.infer<typeof CreateTeacherDto>,
  ) {
    const teacher = await this.onboarding.createTeacher(dto);
    await this.admin.audit(req.user!.id, 'teacher.create', 'user', teacher.id);
    return teacher;
  }

  @Patch('api/admin/teachers/:teacherId')
  @Roles('ADMIN')
  @RequirePermission('teachers')
  @AuditAction({ action: 'teacher.update', targetType: 'user', targetIdParam: 'teacherId' })
  updateTeacher(
    @Param('teacherId') teacherId: string,
    @Body(new ZodBodyPipe(UpdateTeacherDto)) dto: z.infer<typeof UpdateTeacherDto>,
  ) {
    return this.admin.updateTeacher(teacherId, dto);
  }

  @Get('api/admin/students')
  @Roles('ADMIN')
  @RequirePermission('students', 'parents')
  students(
    @Query()
    q: {
      gradeId?: string;
      courseId?: string;
      groupId?: string;
      teacherId?: string;
      search?: string;
      name?: string;
      phone?: string;
      deleted?: string;
      page?: string;
      limit?: string;
    },
    @Res({ passthrough: true }) res?: Response,
  ) {
    return this.admin.listStudents(q, res);
  }

  @Post('api/admin/students')
  @Roles('ADMIN')
  @RequirePermission('students')
  async createStudent(
    @Req() req: Request,
    @Body(new ZodBodyPipe(CreateStudentDto)) dto: z.infer<typeof CreateStudentDto>,
  ) {
    const student = await this.onboarding.createStudent(dto);
    await this.admin.audit(req.user!.id, 'student.create', 'user', student.id);
    return student;
  }

  @Get('api/admin/students/:studentId')
  @Roles('ADMIN')
  @RequirePermission('students')
  profile(@Param('studentId') studentId: string) {
    return this.admin.studentProfile(studentId);
  }

  @Patch('api/admin/students/:studentId')
  @Roles('ADMIN')
  @RequirePermission('students')
  @AuditAction({ action: 'student.update', targetType: 'user', targetIdParam: 'studentId' })
  updateStudent(
    @Param('studentId') studentId: string,
    @Body(new ZodBodyPipe(UpdateStudentDto)) dto: z.infer<typeof UpdateStudentDto>,
  ) {
    return this.admin.updateStudent(studentId, dto);
  }

  @Delete('api/admin/students/:studentId/groups/:groupId')
  @Roles('ADMIN')
  @RequirePermission('students')
  @AuditAction({
    action: 'student.group.remove',
    targetType: 'group',
    targetIdParam: 'groupId',
    extraParams: { studentId: 'studentId' },
  })
  removeStudentFromGroup(
    @Param('studentId') studentId: string,
    @Param('groupId') groupId: string,
  ) {
    return this.admin.removeStudentFromGroup(studentId, groupId);
  }

  @Patch('api/admin/students/:studentId/groups/:groupId/move')
  @Roles('ADMIN')
  @RequirePermission('students')
  @AuditAction({
    action: 'student.group.move',
    targetType: 'group',
    targetIdBodyField: 'targetGroupId',
    extraParams: { studentId: 'studentId', fromGroupId: 'groupId' },
  })
  moveStudentGroup(
    @Param('studentId') studentId: string,
    @Param('groupId') groupId: string,
    @Body(new ZodBodyPipe(AdminMoveStudentDto))
    dto: z.infer<typeof AdminMoveStudentDto>,
  ) {
    return this.admin.moveStudentGroup(studentId, groupId, dto.targetGroupId);
  }

  @Get('api/admin/parents')
  @Roles('ADMIN')
  @RequirePermission('parents')
  parents(
    @Query()
    q: {
      status?: 'ACTIVE' | 'SUSPENDED';
      search?: string;
      name?: string;
      phone?: string;
      deleted?: string;
      page?: string;
      limit?: string;
    },
    @Res({ passthrough: true }) res?: Response,
  ) {
    return this.admin.listParents(q, res);
  }

  @Post('api/admin/parents')
  @Roles('ADMIN')
  @RequirePermission('parents')
  async createParent(
    @Req() req: Request,
    @Body(new ZodBodyPipe(CreateParentDto)) dto: z.infer<typeof CreateParentDto>,
  ) {
    const parent = await this.onboarding.createParent(dto);
    await this.admin.audit(req.user!.id, 'parent.create', 'user', parent.id);
    return parent;
  }

  @Get('api/admin/parents/:parentId')
  @Roles('ADMIN')
  @RequirePermission('parents')
  parentProfile(@Param('parentId') parentId: string) {
    return this.admin.parentProfile(parentId);
  }

  @Patch('api/admin/parents/:parentId')
  @Roles('ADMIN')
  @RequirePermission('parents')
  @AuditAction({ action: 'parent.update', targetType: 'user', targetIdParam: 'parentId' })
  updateParent(
    @Param('parentId') parentId: string,
    @Body(new ZodBodyPipe(UpdateParentDto)) dto: z.infer<typeof UpdateParentDto>,
  ) {
    return this.admin.updateParent(parentId, dto);
  }

  @Post('api/admin/parent-links')
  @Roles('ADMIN')
  @RequirePermission('parents')
  @AuditAction({
    action: 'parent.link.create',
    targetType: 'parent_link',
    targetIdBodyField: 'studentId',
  })
  linkParentChild(
    @Body(new ZodBodyPipe(AdminParentLinkDto)) dto: z.infer<typeof AdminParentLinkDto>,
  ) {
    return this.admin.linkParentChild(dto.parentId, dto.studentId);
  }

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
    return this.admin.listCourses(q, res);
  }

  @Post('api/admin/courses')
  @Roles('ADMIN')
  @RequirePermission('courses')
  async createCourse(
    @Req() req: Request,
    @Body(new ZodBodyPipe(AdminCreateCourseDto))
    dto: z.infer<typeof AdminCreateCourseDto>,
  ) {
    const course = await this.admin.createCourse(dto);
    await this.admin.audit(req.user!.id, 'course.create', 'course', course.id);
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
    return this.admin.updateCourse(courseId, dto);
  }

  @Get('api/admin/groups')
  @Roles('ADMIN')
  @RequirePermission('courses', 'students')
  groups(
    @Query() q: { deleted?: string; courseId?: string; page?: string; limit?: string },
    @Res({ passthrough: true }) res?: Response,
  ) {
    return this.admin.listGroups(q, res);
  }

  @Get('api/admin/parent-links')
  @Roles('ADMIN')
  @RequirePermission('parents')
  parentLinks(
    @Query() q: { deleted?: string; page?: string; limit?: string },
    @Res({ passthrough: true }) res?: Response,
  ) {
    return this.admin.listParentLinks(q, res);
  }

  @Post('api/admin/users/:id/reset-password')
  @Roles('ADMIN')
  @RequirePermission('users')
  async resetUserPassword(
    @Req() req: Request,
    @Param('id') userId: string,
    @Body(new ZodBodyPipe(ResetUserPasswordDto))
    dto: z.infer<typeof ResetUserPasswordDto>,
  ) {
    return this.admin.resetUserPassword(req.user!.id, userId, dto);
  }

  @Patch('api/admin/users/:userId/status')
  @Roles('ADMIN')
  @RequirePermission('users')
  @AuditAction({ action: 'user.status', targetType: 'user', targetIdParam: 'userId' })
  setUserStatus(
    @Param('userId') userId: string,
    @Body(new ZodBodyPipe(SetUserStatusDto))
    dto: z.infer<typeof SetUserStatusDto>,
  ) {
    return this.admin.setUserStatus(userId, dto.isActive, dto);
  }

  @Delete('api/admin/users/:userId')
  @Roles('ADMIN')
  @RequirePermission('users')
  @AuditAction({ action: 'user.delete', targetType: 'user', targetIdParam: 'userId' })
  deleteUser(@Param('userId') userId: string) {
    return this.admin.deleteUser(userId);
  }

  @Post('api/admin/users/:userId/restore')
  @Roles('ADMIN')
  @RequirePermission('users')
  @AuditAction({ action: 'user.restore', targetType: 'user', targetIdParam: 'userId' })
  restoreUser(@Param('userId') userId: string) {
    return this.admin.restoreUser(userId);
  }

  @Delete('api/admin/courses/:courseId')
  @Roles('ADMIN')
  @RequirePermission('courses')
  @AuditAction({ action: 'course.delete', targetType: 'course', targetIdParam: 'courseId' })
  deleteCourse(@Param('courseId') courseId: string) {
    return this.admin.deleteCourse(courseId);
  }

  @Post('api/admin/courses/:courseId/restore')
  @Roles('ADMIN')
  @RequirePermission('courses')
  @AuditAction({ action: 'course.restore', targetType: 'course', targetIdParam: 'courseId' })
  restoreCourse(@Param('courseId') courseId: string) {
    return this.admin.restoreCourse(courseId);
  }

  @Delete('api/admin/groups/:groupId')
  @Roles('ADMIN')
  @RequirePermission('courses')
  @AuditAction({ action: 'group.delete', targetType: 'group', targetIdParam: 'groupId' })
  deleteGroup(@Param('groupId') groupId: string) {
    return this.admin.deleteGroup(groupId);
  }

  @Post('api/admin/groups/:groupId/restore')
  @Roles('ADMIN')
  @RequirePermission('courses')
  @AuditAction({ action: 'group.restore', targetType: 'group', targetIdParam: 'groupId' })
  restoreGroup(@Param('groupId') groupId: string) {
    return this.admin.restoreGroup(groupId);
  }

  @Delete('api/admin/parent-links/:parentId/:studentId')
  @Roles('ADMIN')
  @RequirePermission('parents')
  @AuditAction({
    action: 'parent.link.delete',
    targetType: 'parent_link',
    targetIdParam: 'studentId',
    extraParams: { parentId: 'parentId' },
  })
  deleteParentLink(
    @Param('parentId') parentId: string,
    @Param('studentId') studentId: string,
  ) {
    return this.admin.deleteParentLink(parentId, studentId);
  }

  @Post('api/admin/parent-links/:parentId/:studentId/restore')
  @Roles('ADMIN')
  @RequirePermission('parents')
  @AuditAction({
    action: 'parent.link.restore',
    targetType: 'parent_link',
    targetIdParam: 'studentId',
    extraParams: { parentId: 'parentId' },
  })
  restoreParentLink(
    @Param('parentId') parentId: string,
    @Param('studentId') studentId: string,
  ) {
    return this.admin.restoreParentLink(parentId, studentId);
  }

  @Post('api/admin/students/:studentId/enroll')
  @Roles('ADMIN')
  @RequirePermission('students')
  @AuditAction({
    action: 'student.enroll',
    targetType: 'group',
    targetIdBodyField: 'groupId',
    extraParams: { studentId: 'studentId' },
  })
  enroll(
    @Param('studentId') studentId: string,
    @Body(new ZodBodyPipe(AdminEnrollDto))
    dto: z.infer<typeof AdminEnrollDto>,
  ) {
    return this.admin.adminEnroll(studentId, dto.groupId);
  }

  @Get('api/admin/audit')
  @Roles('ADMIN')
  @RequirePermission('audit')
  auditLog(
    @Query('limit') limit?: string,
    @Query('page') page?: string,
    @Query('action') action?: string,
    @Query('actorId') actorId?: string,
    @Query('userId') userId?: string,
    @Query('category') category?: string,
    @Query('actor') actor?: string,
    @Query('target') target?: string,
    @Query('actorRole') actorRole?: string,
    @Query('endpoint') endpoint?: string,
    @Query('responseType') responseType?: string,
    @Res({ passthrough: true }) res?: Response,
  ) {
    return this.admin.listAudit(
      Number(limit) || 100,
      {
        action,
        actorId,
        userId,
        category,
        actor,
        target,
        actorRole,
        endpoint,
        responseType,
        page,
      },
      res,
    );
  }

  @Get('api/admin/errors/tail')
  @Roles('ADMIN')
  @RequirePermission('audit')
  errorTail() {
    return this.admin.errorTail();
  }

  @Get('api/admin/roles')
  @Roles('ADMIN')
  @RequirePermission('roles')
  roles(
    @Query() q: { page?: string; limit?: string },
    @Res({ passthrough: true }) res?: Response,
  ) {
    return this.admin.listAdminRoles(q, res);
  }

  @Post('api/admin/roles')
  @Roles('ADMIN')
  @RequirePermission('roles')
  async createRole(
    @Req() req: Request,
    @Body(new ZodBodyPipe(AdminRoleDto)) dto: z.infer<typeof AdminRoleDto>,
  ) {
    const role = await this.admin.createAdminRole(dto.name, dto.permissions);
    await this.admin.audit(req.user!.id, 'role.create', 'admin_role', role.id, dto);
    return role;
  }

  @Patch('api/admin/roles/:roleId')
  @Roles('ADMIN')
  @RequirePermission('roles')
  async updateRole(
    @Req() req: Request,
    @Param('roleId') roleId: string,
    @Body(new ZodBodyPipe(AdminRoleUpdateDto)) dto: z.infer<typeof AdminRoleUpdateDto>,
  ) {
    const role = await this.admin.updateAdminRole(roleId, dto);
    await this.admin.audit(req.user!.id, 'role.update', 'admin_role', roleId, dto);
    return role;
  }

  @Get('api/admin/admins')
  @Roles('ADMIN')
  @RequirePermission('roles')
  admins(
    @Query() q: { page?: string; limit?: string },
    @Res({ passthrough: true }) res?: Response,
  ) {
    return this.admin.listAdmins(q, res);
  }

  @Patch('api/admin/admins/:userId/role')
  @Roles('ADMIN')
  @RequirePermission('roles')
  async assignAdminRole(
    @Req() req: Request,
    @Param('userId') userId: string,
    @Body(new ZodBodyPipe(AdminRoleAssignDto)) dto: z.infer<typeof AdminRoleAssignDto>,
  ) {
    const user = await this.admin.setAdminRole(userId, dto.roleId);
    await this.admin.audit(req.user!.id, 'role.assign', 'user', userId, dto);
    return user;
  }

  @Get('api/admin/notification-settings')
  @Roles('ADMIN')
  @RequirePermission('notifications', 'settings')
  getNotificationSettings() {
    return this.notificationSettings.get();
  }

  @Get('api/admin/notifications')
  @Roles('ADMIN')
  @RequirePermission('notifications')
  recentNotifications(@Query('limit') limit?: string) {
    return this.notifications.recent(Number(limit) || 50);
  }

  @Post('api/admin/notifications/monthly-summary')
  @Roles('ADMIN')
  @RequirePermission('notifications')
  sendMonthlySummary() {
    return this.monthlySummary.run();
  }

  @Patch('api/admin/notification-settings')
  @Roles('ADMIN')
  @RequirePermission('notifications', 'settings')
  @AuditAction({ action: 'settings.notifications', targetType: 'settings', staticTargetId: 'global' })
  async updateNotificationSettings(
    @Body(new ZodBodyPipe(NotificationSettingsDto))
    dto: z.infer<typeof NotificationSettingsDto>,
  ) {
    const updated = await this.notificationSettings.update(dto);
    await this.admin.invalidateAllEntitlementsCache();
    return updated;
  }

  // ---------- Taxonomy ----------

  @Get(['api/admin/taxonomy/grades', 'api/admin/grades'])
  @Roles('ADMIN', 'TEACHER', 'STUDENT')
  grades(@Query('country') country?: string) {
    return this.admin.listGrades(country);
  }

  @Post(['api/admin/taxonomy/grades', 'api/admin/grades'])
  @Roles('ADMIN')
  @RequirePermission('taxonomy')
  createGrade(@Body(new ZodBodyPipe(GradeCreateDto)) dto: z.infer<typeof GradeCreateDto>) {
    return this.admin.createGrade(dto);
  }

  @Put(['api/admin/taxonomy/grades/:id', 'api/admin/grades/:id'])
  @Roles('ADMIN')
  @RequirePermission('taxonomy')
  updateGrade(
    @Param('id') id: string,
    @Body(new ZodBodyPipe(GradeUpdateDto))
    dto: z.infer<typeof GradeUpdateDto>,
  ) {
    return this.admin.updateGrade(id, dto);
  }

  @Patch(['api/admin/taxonomy/grades/:id', 'api/admin/grades/:id'])
  @Roles('ADMIN')
  @RequirePermission('taxonomy')
  patchGrade(
    @Param('id') id: string,
    @Body(new ZodBodyPipe(GradeUpdateDto))
    dto: z.infer<typeof GradeUpdateDto>,
  ) {
    return this.admin.updateGrade(id, dto);
  }

  @Delete(['api/admin/taxonomy/grades/:id', 'api/admin/grades/:id'])
  @Roles('ADMIN')
  @RequirePermission('taxonomy')
  deleteGrade(@Param('id') id: string) {
    return this.admin.deleteGrade(id);
  }

  @Get('api/admin/taxonomy/semesters')
  @Roles('ADMIN', 'TEACHER', 'STUDENT')
  semesters() {
    return this.admin.listSemesters();
  }

  @Post('api/admin/taxonomy/semesters')
  @Roles('ADMIN')
  @RequirePermission('taxonomy')
  createSemester(@Body(new ZodBodyPipe(TaxonomyCreateDto)) dto: z.infer<typeof TaxonomyCreateDto>) {
    return this.admin.createSemester(dto.name, dto.displayOrder);
  }

  @Put('api/admin/taxonomy/semesters/:id')
  @Roles('ADMIN')
  @RequirePermission('taxonomy')
  updateSemester(
    @Param('id') id: string,
    @Body(new ZodBodyPipe(TaxonomyUpdateDto))
    dto: z.infer<typeof TaxonomyUpdateDto>,
  ) {
    return this.admin.updateSemester(id, dto);
  }

  @Delete('api/admin/taxonomy/semesters/:id')
  @Roles('ADMIN')
  @RequirePermission('taxonomy')
  deleteSemester(@Param('id') id: string) {
    return this.admin.deleteSemester(id);
  }

  @Get(['api/admin/taxonomy/categories', 'api/admin/categories'])
  @Roles('ADMIN', 'TEACHER', 'STUDENT')
  categories() {
    return this.admin.listCategories();
  }

  @Post(['api/admin/taxonomy/categories', 'api/admin/categories'])
  @Roles('ADMIN')
  @RequirePermission('taxonomy')
  createCategory(@Body(new ZodBodyPipe(CategoryCreateDto)) dto: z.infer<typeof CategoryCreateDto>) {
    return this.admin.createCategory(dto);
  }

  @Put(['api/admin/taxonomy/categories/:id', 'api/admin/categories/:id'])
  @Roles('ADMIN')
  @RequirePermission('taxonomy')
  updateCategory(
    @Param('id') id: string,
    @Body(new ZodBodyPipe(CategoryUpdateDto))
    dto: z.infer<typeof CategoryUpdateDto>,
  ) {
    return this.admin.updateCategory(id, dto);
  }

  @Patch(['api/admin/taxonomy/categories/:id', 'api/admin/categories/:id'])
  @Roles('ADMIN')
  @RequirePermission('taxonomy')
  patchCategory(
    @Param('id') id: string,
    @Body(new ZodBodyPipe(CategoryUpdateDto))
    dto: z.infer<typeof CategoryUpdateDto>,
  ) {
    return this.admin.updateCategory(id, dto);
  }

  @Delete(['api/admin/taxonomy/categories/:id', 'api/admin/categories/:id'])
  @Roles('ADMIN')
  @RequirePermission('taxonomy')
  deleteCategory(@Param('id') id: string) {
    return this.admin.deleteCategory(id);
  }

  // ---------- Plans ----------

  @Get('api/admin/plans')
  @Roles('ADMIN')
  @RequirePermission('settings')
  listPlans() {
    return this.admin.listPlans();
  }

  @Post('api/admin/plans')
  @Roles('ADMIN')
  @RequirePermission('settings')
  async createPlan(
    @Req() req: Request,
    @Body(new ZodBodyPipe(AdminCreatePlanDto)) dto: z.infer<typeof AdminCreatePlanDto>,
  ) {
    const plan = await this.admin.createPlan(dto);
    await this.admin.audit(req.user!.id, 'plan.create', 'plan', plan.id, dto);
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
    const plan = await this.admin.updatePlan(id, dto);
    await this.admin.audit(req.user!.id, 'plan.update', 'plan', plan.id, dto);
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
    return this.admin.listPromoCodes(q, res);
  }

  @Post('api/admin/promo-codes')
  @Roles('ADMIN')
  @RequirePermission('settings')
  async createPromoCode(
    @Req() req: Request,
    @Body(new ZodBodyPipe(AdminCreatePromoCodeDto))
    dto: z.infer<typeof AdminCreatePromoCodeDto>,
  ) {
    const promo = await this.admin.createPromoCode(dto);
    await this.admin.audit(req.user!.id, 'promo_code.create', 'promo_code', promo.id, dto);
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
    const promo = await this.admin.updatePromoCode(id, dto);
    await this.admin.audit(req.user!.id, 'promo_code.update', 'promo_code', promo.id, dto);
    return promo;
  }

  // ---------- Teacher Entitlements & Drawer ----------

  @Get('api/admin/teachers/:id/entitlements')
  @Roles('ADMIN')
  @RequirePermission('teachers')
  getTeacherEntitlements(@Param('id') id: string) {
    return this.admin.getTeacherEntitlements(id);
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
    return this.admin.assignTeacherSubscription(id, dto, req.user!.id);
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
    return this.admin.grantTeacherGift(id, dto, req.user!.id);
  }
}

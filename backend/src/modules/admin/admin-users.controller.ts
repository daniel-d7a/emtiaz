import { Body, Controller, Delete, Get, Param, Patch, Post, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { Roles } from '../../auth/roles.decorator';
import { RequirePermission } from '../../lib/admin-permissions';
import {
  AdminEnrollDto,
  AdminMoveStudentDto,
  AdminParentLinkDto,
  CreateParentDto,
  CreateStudentDto,
  CreateTeacherDto,
  ResetUserPasswordDto,
  SetUserStatusDto,
  UpdateParentDto,
  UpdateStudentDto,
  UpdateTeacherDto,
  ZodBodyPipe,
} from '../../lib/schemas';
import { AuditAction } from './audit.interceptor';
import { AdminAuditService } from './admin-audit.service';
import { AdminUsersService } from './admin-users.service';
import { OnboardingService } from '../onboarding/onboarding.service';

@Controller()
export class AdminUsersController {
  constructor(
    private readonly usersService: AdminUsersService,
    private readonly auditService: AdminAuditService,
    private readonly onboarding: OnboardingService,
  ) {}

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
    return this.usersService.listTeachers(q, res);
  }

  @Post('api/admin/teachers')
  @Roles('ADMIN')
  @RequirePermission('teachers')
  async createTeacher(
    @Req() req: Request,
    @Body(new ZodBodyPipe(CreateTeacherDto)) dto: z.infer<typeof CreateTeacherDto>,
  ) {
    const teacher = await this.onboarding.createTeacher(dto);
    await this.auditService.audit(req.user!.id, 'teacher.create', 'user', teacher.id);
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
    return this.usersService.updateTeacher(teacherId, dto);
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
    return this.usersService.listStudents(q, res);
  }

  @Post('api/admin/students')
  @Roles('ADMIN')
  @RequirePermission('students')
  async createStudent(
    @Req() req: Request,
    @Body(new ZodBodyPipe(CreateStudentDto)) dto: z.infer<typeof CreateStudentDto>,
  ) {
    const student = await this.onboarding.createStudent(dto);
    await this.auditService.audit(req.user!.id, 'student.create', 'user', student.id);
    return student;
  }

  @Get('api/admin/students/:studentId')
  @Roles('ADMIN')
  @RequirePermission('students')
  profile(@Param('studentId') studentId: string) {
    return this.usersService.studentProfile(studentId);
  }

  @Patch('api/admin/students/:studentId')
  @Roles('ADMIN')
  @RequirePermission('students')
  @AuditAction({ action: 'student.update', targetType: 'user', targetIdParam: 'studentId' })
  updateStudent(
    @Param('studentId') studentId: string,
    @Body(new ZodBodyPipe(UpdateStudentDto)) dto: z.infer<typeof UpdateStudentDto>,
  ) {
    return this.usersService.updateStudent(studentId, dto);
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
    return this.usersService.removeStudentFromGroup(studentId, groupId);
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
    return this.usersService.moveStudentGroup(studentId, groupId, dto.targetGroupId);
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
    return this.usersService.adminEnroll(studentId, dto.groupId);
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
    return this.usersService.listParents(q, res);
  }

  @Post('api/admin/parents')
  @Roles('ADMIN')
  @RequirePermission('parents')
  async createParent(
    @Req() req: Request,
    @Body(new ZodBodyPipe(CreateParentDto)) dto: z.infer<typeof CreateParentDto>,
  ) {
    const parent = await this.onboarding.createParent(dto);
    await this.auditService.audit(req.user!.id, 'parent.create', 'user', parent.id);
    return parent;
  }

  @Get('api/admin/parents/:parentId')
  @Roles('ADMIN')
  @RequirePermission('parents')
  parentProfile(@Param('parentId') parentId: string) {
    return this.usersService.parentProfile(parentId);
  }

  @Patch('api/admin/parents/:parentId')
  @Roles('ADMIN')
  @RequirePermission('parents')
  @AuditAction({ action: 'parent.update', targetType: 'user', targetIdParam: 'parentId' })
  updateParent(
    @Param('parentId') parentId: string,
    @Body(new ZodBodyPipe(UpdateParentDto)) dto: z.infer<typeof UpdateParentDto>,
  ) {
    return this.usersService.updateParent(parentId, dto);
  }

  @Get('api/admin/parent-links')
  @Roles('ADMIN')
  @RequirePermission('parents')
  parentLinks(
    @Query() q: { deleted?: string; page?: string; limit?: string },
    @Res({ passthrough: true }) res?: Response,
  ) {
    return this.usersService.listParentLinks(q, res);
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
    return this.usersService.linkParentChild(dto.parentId, dto.studentId);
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
    return this.usersService.deleteParentLink(parentId, studentId);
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
    return this.usersService.restoreParentLink(parentId, studentId);
  }

  @Post('api/admin/users/:id/reset-password')
  @Roles('ADMIN')
  @RequirePermission('users')
  resetUserPassword(
    @Req() req: Request,
    @Param('id') userId: string,
    @Body(new ZodBodyPipe(ResetUserPasswordDto))
    dto: z.infer<typeof ResetUserPasswordDto>,
  ) {
    return this.usersService.resetUserPassword(req.user!.id, userId, dto);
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
    return this.usersService.setUserStatus(userId, dto.isActive, dto);
  }

  @Delete('api/admin/users/:userId')
  @Roles('ADMIN')
  @RequirePermission('users')
  @AuditAction({ action: 'user.delete', targetType: 'user', targetIdParam: 'userId' })
  deleteUser(@Param('userId') userId: string) {
    return this.usersService.deleteUser(userId);
  }

  @Post('api/admin/users/:userId/restore')
  @Roles('ADMIN')
  @RequirePermission('users')
  @AuditAction({ action: 'user.restore', targetType: 'user', targetIdParam: 'userId' })
  restoreUser(@Param('userId') userId: string) {
    return this.usersService.restoreUser(userId);
  }
}

import { Injectable, type OnApplicationBootstrap } from '@nestjs/common';
import type { Response } from 'express';
import type { CategoryItem, GradeItem, ResetUserPasswordResultDto } from '../../../shared/api';
import type { AdminPermission } from '../../lib/admin-permissions';
import { AdminAuditService } from './admin-audit.service';
import { AdminUsersService } from './admin-users.service';
import { AdminContentService } from './admin-content.service';
import { AdminBillingService } from './admin-billing.service';

/** Facade composing admin audit, user directory, content/taxonomy, and billing services. */
@Injectable()
export class AdminService implements OnApplicationBootstrap {
  constructor(
    private readonly auditService: AdminAuditService,
    private readonly usersService: AdminUsersService,
    private readonly contentService: AdminContentService,
    private readonly billingService: AdminBillingService,
  ) {}

  async onApplicationBootstrap() {
    await this.auditService.pruneOldAuditLogs();
  }

  overview() {
    return this.contentService.overview();
  }

  listTeachers(
    filters: Parameters<AdminUsersService['listTeachers']>[0],
    res?: Response,
  ) {
    return this.usersService.listTeachers(filters, res);
  }

  audit(
    actorId: string,
    action: string,
    targetType: string,
    targetId: string | null,
    metadata?: Record<string, unknown>,
    opts: { endpoint?: string; responseType?: string } = {},
  ) {
    return this.auditService.audit(actorId, action, targetType, targetId, metadata, opts);
  }

  listAudit(
    rawLimit = 100,
    filters: Parameters<AdminAuditService['listAudit']>[1] = {},
    res?: Response,
  ) {
    return this.auditService.listAudit(rawLimit, filters, res);
  }

  errorTail() {
    return this.auditService.errorTail();
  }

  resetUserPassword(
    adminId: string,
    userId: string,
    dto?: { password?: string },
  ): Promise<ResetUserPasswordResultDto> {
    return this.usersService.resetUserPassword(adminId, userId, dto);
  }

  setUserStatus(
    userId: string,
    isActive: boolean,
    opts: { revokeSessions?: boolean } = {},
  ) {
    return this.usersService.setUserStatus(userId, isActive, opts);
  }

  invalidateAllEntitlementsCache() {
    return this.usersService.invalidateAllEntitlementsCache();
  }

  deleteUser(userId: string) {
    return this.usersService.deleteUser(userId);
  }

  updateTeacher(
    teacherId: string,
    dto: Parameters<AdminUsersService['updateTeacher']>[1],
  ) {
    return this.usersService.updateTeacher(teacherId, dto);
  }

  restoreUser(userId: string) {
    return this.usersService.restoreUser(userId);
  }

  listStudents(
    filters: Parameters<AdminUsersService['listStudents']>[0],
    res?: Response,
  ) {
    return this.usersService.listStudents(filters, res);
  }

  updateStudent(
    studentId: string,
    dto: Parameters<AdminUsersService['updateStudent']>[1],
  ) {
    return this.usersService.updateStudent(studentId, dto);
  }

  studentProfile(studentId: string) {
    return this.usersService.studentProfile(studentId);
  }

  removeStudentFromGroup(studentId: string, groupId: string) {
    return this.usersService.removeStudentFromGroup(studentId, groupId);
  }

  moveStudentGroup(studentId: string, fromGroupId: string, toGroupId: string) {
    return this.usersService.moveStudentGroup(studentId, fromGroupId, toGroupId);
  }

  moveStudent(studentId: string, fromGroupId: string, toGroupId: string) {
    return this.usersService.moveStudent(studentId, fromGroupId, toGroupId);
  }

  listParents(
    filters: Parameters<AdminUsersService['listParents']>[0],
    res?: Response,
  ) {
    return this.usersService.listParents(filters, res);
  }

  updateParent(parentId: string, dto: { name?: string; phoneNumber?: string }) {
    return this.usersService.updateParent(parentId, dto);
  }

  parentProfile(parentId: string) {
    return this.usersService.parentProfile(parentId);
  }

  linkParentChild(parentId: string, studentId: string) {
    return this.usersService.linkParentChild(parentId, studentId);
  }

  listCourses(
    filters: Parameters<AdminContentService['listCourses']>[0],
    res?: Response,
  ) {
    return this.contentService.listCourses(filters, res);
  }

  createCourse(dto: Parameters<AdminContentService['createCourse']>[0]) {
    return this.contentService.createCourse(dto);
  }

  updateCourse(
    courseId: string,
    dto: Parameters<AdminContentService['updateCourse']>[1],
  ) {
    return this.contentService.updateCourse(courseId, dto);
  }

  listGroups(
    filters: { deleted?: string; courseId?: string; page?: string; limit?: string } = {},
    res?: Response,
  ) {
    return this.contentService.listGroups(filters, res);
  }

  listParentLinks(
    filters: { deleted?: string; page?: string; limit?: string } = {},
    res?: Response,
  ) {
    return this.usersService.listParentLinks(filters, res);
  }

  deleteCourse(courseId: string) {
    return this.contentService.deleteCourse(courseId);
  }

  restoreCourse(courseId: string) {
    return this.contentService.restoreCourse(courseId);
  }

  deleteGroup(groupId: string) {
    return this.contentService.deleteGroup(groupId);
  }

  restoreGroup(groupId: string) {
    return this.contentService.restoreGroup(groupId);
  }

  deleteParentLink(parentId: string, studentId: string) {
    return this.usersService.deleteParentLink(parentId, studentId);
  }

  restoreParentLink(parentId: string, studentId: string) {
    return this.usersService.restoreParentLink(parentId, studentId);
  }

  adminEnroll(studentId: string, groupId: string) {
    return this.usersService.adminEnroll(studentId, groupId);
  }

  listAdminRoles(filters: { page?: string; limit?: string } = {}, res?: Response) {
    return this.auditService.listAdminRoles(filters, res);
  }

  createAdminRole(name: string, permissions: AdminPermission[]) {
    return this.auditService.createAdminRole(name, permissions);
  }

  updateAdminRole(id: string, dto: { name?: string; permissions?: AdminPermission[] }) {
    return this.auditService.updateAdminRole(id, dto);
  }

  listAdmins(filters: { page?: string; limit?: string } = {}, res?: Response) {
    return this.auditService.listAdmins(filters, res);
  }

  setAdminRole(userId: string, roleId: string | null) {
    return this.auditService.setAdminRole(userId, roleId);
  }

  listGrades(country?: string): Promise<GradeItem[]> {
    return this.contentService.listGrades(country);
  }

  createGrade(dto: Parameters<AdminContentService['createGrade']>[0]) {
    return this.contentService.createGrade(dto);
  }

  updateGrade(id: string, dto: Parameters<AdminContentService['updateGrade']>[1]) {
    return this.contentService.updateGrade(id, dto);
  }

  deleteGrade(id: string) {
    return this.contentService.deleteGrade(id);
  }

  listSemesters() {
    return this.contentService.listSemesters();
  }

  createSemester(name: string, displayOrder?: number) {
    return this.contentService.createSemester(name, displayOrder);
  }

  updateSemester(id: string, dto: { name?: string; displayOrder?: number }) {
    return this.contentService.updateSemester(id, dto);
  }

  deleteSemester(id: string) {
    return this.contentService.deleteSemester(id);
  }

  listCategories(): Promise<CategoryItem[]> {
    return this.contentService.listCategories();
  }

  createCategory(dto: Parameters<AdminContentService['createCategory']>[0]) {
    return this.contentService.createCategory(dto);
  }

  updateCategory(id: string, dto: Parameters<AdminContentService['updateCategory']>[1]) {
    return this.contentService.updateCategory(id, dto);
  }

  deleteCategory(id: string) {
    return this.contentService.deleteCategory(id);
  }

  listPlans() {
    return this.billingService.listPlans();
  }

  createPlan(dto: Parameters<AdminBillingService['createPlan']>[0]) {
    return this.billingService.createPlan(dto);
  }

  updatePlan(id: string, dto: Parameters<AdminBillingService['updatePlan']>[1]) {
    return this.billingService.updatePlan(id, dto);
  }

  listPromoCodes(filters: { page?: string; limit?: string } = {}, res?: Response) {
    return this.billingService.listPromoCodes(filters, res);
  }

  createPromoCode(dto: Parameters<AdminBillingService['createPromoCode']>[0]) {
    return this.billingService.createPromoCode(dto);
  }

  updatePromoCode(
    id: string,
    dto: Parameters<AdminBillingService['updatePromoCode']>[1],
  ) {
    return this.billingService.updatePromoCode(id, dto);
  }

  getTeacherEntitlements(teacherId: string) {
    return this.billingService.getTeacherEntitlements(teacherId);
  }

  assignTeacherSubscription(
    teacherId: string,
    dto: Parameters<AdminBillingService['assignTeacherSubscription']>[1],
    actorId: string,
  ) {
    return this.billingService.assignTeacherSubscription(teacherId, dto, actorId);
  }

  grantTeacherGift(
    teacherId: string,
    dto: Parameters<AdminBillingService['grantTeacherGift']>[1],
    actorId: string,
  ) {
    return this.billingService.grantTeacherGift(teacherId, dto, actorId);
  }
}

import {
  BadRequestException,
  ConflictException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import type { Response } from 'express';
import { randomInt, randomUUID } from 'node:crypto';
import { hashPassword } from 'better-auth/crypto';
import {
  and,
  asc,
  count,
  countDistinct,
  desc,
  eq,
  ilike,
  inArray,
  isNotNull,
  isNull,
  or,
  sql,
  sum,
} from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db } from '../../db';
import { buildSyntheticEmail, isSyntheticEmail } from '../../lib/synthetic-email';
import { parsePagination, setPaginationHeaders } from '../../lib/pagination';
import { NotificationsService } from '../notifications/notifications.service';
import { TeacherEntitlementsService } from '../teacher/teacher-entitlements.service';
import { RedisService } from '../redis/redis.service';
import { invalidatePublicTeacherCaches } from '../redis/cache-keys';
import { sessionRevocationStore } from '../../auth/session-revocation';
import {
  accounts,
  categories,
  courses,
  grades,
  groupLessonAccess,
  groupStudents,
  groups,
  lessonAttendance,
  lessons,
  modules,
  notifications,
  parentReports,
  parentStudents,
  quizAttempts,
  users,
} from '../../db/schema';
import type { ResetUserPasswordResultDto } from '../../../shared/api';
import {
  serializeAdminDeliveredReport,
  serializeAdminParentChild,
  serializeAdminParentLink,
  serializeAdminParentProfile,
  serializeAdminParentReport,
  serializeAdminParentRow,
  serializeAdminStudentProfile,
  serializeAdminStudentRow,
  serializeAdminTeacherRow,
  serializeUser,
} from '../../lib/serializers';
import { AdminAuditService } from './admin-audit.service';

function generateTemporaryPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*';
  let rand = '';
  for (let i = 0; i < 10; i++) {
    rand += chars[randomInt(0, chars.length)];
  }
  return `Emtyaz#${rand}`;
}

/** Manages teacher, student, and parent directories, profiles, status, enrollment, and links. */
@Injectable()
export class AdminUsersService {
  constructor(
    private readonly notifications: NotificationsService,
    private readonly auditService: AdminAuditService,
    @Inject(forwardRef(() => TeacherEntitlementsService))
    private readonly entitlements: TeacherEntitlementsService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  async listTeachers(
    filters: {
      status?: 'ACTIVE' | 'SUSPENDED';
      search?: string;
      name?: string;
      phone?: string;
      subjectId?: string;
      deleted?: string;
      page?: string;
      limit?: string;
    },
    res?: Response,
  ) {
    const { page, limit, offset } = parsePagination(filters);
    const deleted = filters.deleted === 'true';
    const conditions = [
      eq(users.role, 'TEACHER'),
      deleted ? isNotNull(users.deletedAt) : isNull(users.deletedAt),
    ];
    if (filters.status === 'ACTIVE') conditions.push(eq(users.isActive, true));
    if (filters.status === 'SUSPENDED') conditions.push(eq(users.isActive, false));
    if (filters.subjectId) conditions.push(eq(users.subjectCategoryId, filters.subjectId));
    if (filters.name) conditions.push(ilike(users.name, `%${filters.name}%`));
    if (filters.phone) conditions.push(ilike(users.phoneNumber, `%${filters.phone}%`));
    if (filters.search) {
      conditions.push(
        or(
          ilike(users.name, `%${filters.search}%`),
          ilike(users.email, `%${filters.search}%`),
          ilike(users.phoneNumber, `%${filters.search}%`),
        )!,
      );
    }
    const whereClause = and(...conditions);
    const [[totalRow], rows] = await Promise.all([
      db.select({ total: count() }).from(users).where(whereClause),
      db
        .select({
          id: users.id,
          name: users.name,
          email: users.email,
          phoneNumber: users.phoneNumber,
          role: users.role,
          isActive: users.isActive,
          createdAt: users.createdAt,
          deletedAt: users.deletedAt,
          landingSlug: users.landingSlug,
          landingPublished: users.landingPublished,
          isTopTeacher: users.isTopTeacher,
          subjectCategoryId: users.subjectCategoryId,
          subject: { id: categories.id, name: categories.name },
        })
        .from(users)
        .leftJoin(categories, eq(users.subjectCategoryId, categories.id))
        .where(whereClause)
        .orderBy(asc(users.name))
        .limit(limit)
        .offset(offset),
    ]);
    setPaginationHeaders(res, { total: Number(totalRow?.total ?? 0), page, limit });
    const ids = rows.map((row) => row.id);
    if (!ids.length) return [];
    const [courseCounts, groupCounts, studentCounts] = await Promise.all([
      db
        .select({ teacherId: courses.teacherId, value: count() })
        .from(courses)
        .where(and(inArray(courses.teacherId, ids), isNull(courses.deletedAt)))
        .groupBy(courses.teacherId),
      db
        .select({ teacherId: courses.teacherId, value: count() })
        .from(groups)
        .innerJoin(courses, eq(groups.courseId, courses.id))
        .where(
          and(
            inArray(courses.teacherId, ids),
            isNull(courses.deletedAt),
            isNull(groups.deletedAt),
          ),
        )
        .groupBy(courses.teacherId),
      db
        .select({ teacherId: courses.teacherId, value: countDistinct(groupStudents.studentId) })
        .from(groupStudents)
        .innerJoin(groups, eq(groupStudents.groupId, groups.id))
        .innerJoin(courses, eq(groups.courseId, courses.id))
        .innerJoin(users, eq(groupStudents.studentId, users.id))
        .where(
          and(
            inArray(courses.teacherId, ids),
            isNull(courses.deletedAt),
            isNull(groups.deletedAt),
            isNull(users.deletedAt),
          ),
        )
        .groupBy(courses.teacherId),
    ]);
    const numberFor = (
      list: Array<{ teacherId: string; value: number | string }>,
      teacherId: string,
    ) => Number(list.find((row) => row.teacherId === teacherId)?.value ?? 0);
    return rows.map((row) =>
      serializeAdminTeacherRow({
        ...row,
        courseCount: numberFor(courseCounts, row.id),
        groupCount: numberFor(groupCounts, row.id),
        uniqueStudentCount: numberFor(studentCounts, row.id),
      }),
    );
  }

  async resetUserPassword(
    adminId: string,
    userId: string,
    dto?: { password?: string },
  ): Promise<ResetUserPasswordResultDto> {
    const [user] = await db.select().from(users).where(eq(users.id, userId));
    if (!user) throw new NotFoundException('User not found');

    const passwordToSet =
      dto?.password && dto.password.trim().length >= 8
        ? dto.password.trim()
        : generateTemporaryPassword();

    const hashedPassword = await hashPassword(passwordToSet);

    const existingAccount = await db
      .select()
      .from(accounts)
      .where(and(eq(accounts.userId, userId), eq(accounts.providerId, 'credential')))
      .limit(1);

    if (existingAccount.length > 0) {
      await db
        .update(accounts)
        .set({ password: hashedPassword, updatedAt: new Date() })
        .where(eq(accounts.id, existingAccount[0].id));
    } else {
      await db.insert(accounts).values({
        id: randomUUID(),
        accountId: user.email || user.phoneNumber || user.id,
        providerId: 'credential',
        userId: user.id,
        password: hashedPassword,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
    }

    await db
      .update(users)
      .set({ mustChangePassword: true, updatedAt: new Date() })
      .where(eq(users.id, userId));

    await db.execute(sql`DELETE FROM session WHERE user_id = ${userId} OR impersonated_by = ${userId}`);
    await sessionRevocationStore.markBypass(userId);

    await this.auditService.audit(adminId, 'user.password.reset', 'user', userId, {
      forcedChange: true,
    });

    return {
      success: true,
      temporaryPassword: passwordToSet,
      userId: user.id,
      userName: user.name,
      userPhone: user.phoneNumber ?? null,
    };
  }

  async setUserStatus(
    userId: string,
    isActive: boolean,
    opts: { revokeSessions?: boolean } = {},
  ) {
    const [user] = await db.select().from(users).where(eq(users.id, userId));
    if (!user || user.deletedAt) throw new NotFoundException('User not found');
    await db.update(users).set({ isActive }).where(eq(users.id, userId));
    if (!isActive && opts.revokeSessions !== false) {
      await db.execute(sql`DELETE FROM session WHERE user_id = ${userId} OR impersonated_by = ${userId}`);
    }
    await sessionRevocationStore.markBypass(userId);
    if (user.role === 'TEACHER') {
      await invalidatePublicTeacherCaches(this.redis, user.landingSlug);
    }
    return { ok: true };
  }

  private async invalidateEntitlementsForUser(user: { id: string; role: string }) {
    if (user.role === 'TEACHER') {
      await this.entitlements.invalidateCache(user.id);
      return;
    }
    if (user.role === 'STUDENT') {
      const teacherRows = await db
        .selectDistinct({ teacherId: courses.teacherId })
        .from(groupStudents)
        .innerJoin(groups, eq(groupStudents.groupId, groups.id))
        .innerJoin(courses, eq(groups.courseId, courses.id))
        .where(eq(groupStudents.studentId, user.id));
      await Promise.all(
        teacherRows.map((row) => this.entitlements.invalidateCache(row.teacherId)),
      );
    }
  }

  async invalidateAllEntitlementsCache() {
    await this.entitlements.invalidateAllCache();
  }

  async deleteUser(userId: string) {
    const [user] = await db.select().from(users).where(eq(users.id, userId));
    if (!user || user.deletedAt) throw new NotFoundException('User not found');
    await db
      .update(users)
      .set({ isActive: false, deletedAt: new Date() })
      .where(eq(users.id, userId));
    await db.execute(sql`DELETE FROM session WHERE user_id = ${userId} OR impersonated_by = ${userId}`);
    await sessionRevocationStore.markBypass(userId);
    await this.invalidateEntitlementsForUser(user);
    if (user.role === 'TEACHER') {
      await invalidatePublicTeacherCaches(this.redis, user.landingSlug);
    }
    return { ok: true };
  }

  async updateTeacher(
    teacherId: string,
    dto: {
      name?: string;
      phoneNumber?: string;
      subjectId?: string | null;
      isTopTeacher?: boolean;
    },
  ) {
    const [teacher] = await db
      .select()
      .from(users)
      .where(and(eq(users.id, teacherId), eq(users.role, 'TEACHER')));
    if (!teacher || teacher.deletedAt) throw new NotFoundException('Teacher not found');
    const patch: Partial<typeof users.$inferInsert> = {};
    if (dto.name !== undefined) patch.name = dto.name;
    if (dto.phoneNumber !== undefined) {
      if (!dto.phoneNumber) throw new BadRequestException('Phone number cannot be cleared');
      patch.phoneNumber = dto.phoneNumber;
      if (isSyntheticEmail(teacher.email)) {
        patch.email = buildSyntheticEmail(dto.phoneNumber);
      }
    }
    if (dto.subjectId !== undefined) patch.subjectCategoryId = dto.subjectId;
    if (dto.isTopTeacher !== undefined) patch.isTopTeacher = dto.isTopTeacher;
    const [updated] = await db
      .update(users)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(users.id, teacherId))
      .returning()
      .catch((error) => {
        if (error?.code === '23505') throw new ConflictException('Phone number already in use');
        throw error;
      });
    await invalidatePublicTeacherCaches(this.redis, updated.landingSlug);
    return serializeUser(updated);
  }

  async restoreUser(userId: string) {
    const [user] = await db.select().from(users).where(eq(users.id, userId));
    if (!user || !user.deletedAt) throw new NotFoundException('Deleted user not found');
    await db
      .update(users)
      .set({ isActive: true, deletedAt: null })
      .where(eq(users.id, userId))
      .catch((error) => {
        if (error?.code === '23505') {
          throw new ConflictException(
            'Email, phone, or slug is already in use by an active account',
          );
        }
        throw error;
      });
    await sessionRevocationStore.markBypass(userId);
    await this.invalidateEntitlementsForUser(user);
    if (user.role === 'TEACHER') {
      await invalidatePublicTeacherCaches(this.redis, user.landingSlug);
    }
    return { ok: true };
  }

  async listStudents(
    filters: {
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
    res?: Response,
  ) {
    const { page, limit, offset } = parsePagination(filters);
    let groupIds: string[] | null = null;
    if (filters.teacherId || filters.courseId) {
      const conditions = [];
      if (filters.teacherId) conditions.push(eq(courses.teacherId, filters.teacherId));
      if (filters.courseId) conditions.push(eq(courses.id, filters.courseId));
      const rows = await db
        .select({ groupId: groups.id })
        .from(groups)
        .innerJoin(courses, eq(groups.courseId, courses.id))
        .where(and(...conditions, isNull(groups.deletedAt), isNull(courses.deletedAt)));
      if (!rows.length) {
        setPaginationHeaders(res, { total: 0, page, limit });
        return [];
      }
      groupIds = rows.map((r) => r.groupId);
    }
    if (filters.groupId) groupIds = [filters.groupId];

    const deleted = filters.deleted === 'true';
    const conditions = [
      eq(users.role, 'STUDENT'),
      deleted ? isNotNull(users.deletedAt) : isNull(users.deletedAt),
    ];
    if (filters.gradeId) conditions.push(eq(users.gradeId, filters.gradeId));
    if (filters.name) conditions.push(ilike(users.name, `%${filters.name}%`));
    if (filters.phone) conditions.push(ilike(users.phoneNumber, `%${filters.phone}%`));
    if (filters.search) {
      conditions.push(
        or(
          ilike(users.name, `%${filters.search}%`),
          ilike(users.email, `%${filters.search}%`),
          ilike(users.phoneNumber, `%${filters.search}%`),
        )!,
      );
    }
    if (groupIds) {
      const enrolled = await db
        .select({ studentId: groupStudents.studentId })
        .from(groupStudents)
        .where(inArray(groupStudents.groupId, groupIds));
      const ids = enrolled.map((r) => r.studentId);
      if (!ids.length) {
        setPaginationHeaders(res, { total: 0, page, limit });
        return [];
      }
      conditions.push(inArray(users.id, ids));
    }
    const whereClause = and(...conditions);
    const [[totalRow], students] = await Promise.all([
      db.select({ total: count() }).from(users).where(whereClause),
      db
        .select({
          id: users.id,
          name: users.name,
          email: users.email,
          phoneNumber: users.phoneNumber,
          gradeId: users.gradeId,
          isActive: users.isActive,
          createdAt: users.createdAt,
          deletedAt: users.deletedAt,
        })
        .from(users)
        .where(whereClause)
        .orderBy(desc(users.createdAt))
        .limit(limit)
        .offset(offset),
    ]);
    setPaginationHeaders(res, { total: Number(totalRow?.total ?? 0), page, limit });
    const studentIds = students.map((s) => s.id);
    const memberships = studentIds.length
      ? await db
          .select({
            studentId: groupStudents.studentId,
            groupName: groups.name,
            courseId: courses.id,
            courseTitle: courses.title,
          })
          .from(groupStudents)
          .innerJoin(groups, eq(groupStudents.groupId, groups.id))
          .innerJoin(courses, eq(groups.courseId, courses.id))
          .where(
            and(
              inArray(groupStudents.studentId, studentIds),
              isNull(groups.deletedAt),
              isNull(courses.deletedAt),
            ),
          )
      : [];
    return students.map((s) =>
      serializeAdminStudentRow({
        ...s,
        enrollments: memberships
          .filter((m) => m.studentId === s.id)
          .map((m) => ({
            groupName: m.groupName,
            courseId: m.courseId,
            courseTitle: m.courseTitle,
          })),
      }),
    );
  }

  async updateStudent(
    studentId: string,
    dto: { name?: string; phoneNumber?: string; gradeId?: string | null },
  ) {
    const [student] = await db
      .select()
      .from(users)
      .where(and(eq(users.id, studentId), eq(users.role, 'STUDENT')));
    if (!student || student.deletedAt) throw new NotFoundException('Student not found');
    const patch: Partial<typeof users.$inferInsert> = {};
    if (dto.name !== undefined) patch.name = dto.name;
    if (dto.phoneNumber !== undefined) {
      if (!dto.phoneNumber) throw new BadRequestException('Phone number cannot be cleared');
      patch.phoneNumber = dto.phoneNumber;
      if (isSyntheticEmail(student.email)) {
        patch.email = buildSyntheticEmail(dto.phoneNumber);
      }
    }
    if (dto.gradeId !== undefined) patch.gradeId = dto.gradeId;
    const [updated] = await db
      .update(users)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(users.id, studentId))
      .returning()
      .catch((error) => {
        if (error?.code === '23505') throw new ConflictException('Phone number already in use');
        throw error;
      });
    return serializeUser(updated);
  }

  async studentProfile(studentId: string) {
    const [student] = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        phoneNumber: users.phoneNumber,
        gradeId: users.gradeId,
        gradeName: grades.name,
        isActive: users.isActive,
        createdAt: users.createdAt,
        deletedAt: users.deletedAt,
      })
      .from(users)
      .leftJoin(grades, eq(users.gradeId, grades.id))
      .where(and(eq(users.id, studentId), eq(users.role, 'STUDENT')));
    if (!student) throw new NotFoundException('Student not found');

    const parentUser = alias(users, 'parent_user');
    const teacherUser = alias(users, 'teacher_user');
    const [parents, groupRows] = await Promise.all([
      db
        .select({
          id: parentUser.id,
          name: parentUser.name,
          email: parentUser.email,
          phoneNumber: parentUser.phoneNumber,
        })
        .from(parentStudents)
        .innerJoin(parentUser, eq(parentStudents.parentId, parentUser.id))
        .where(
          and(
            eq(parentStudents.studentId, studentId),
            isNull(parentStudents.deletedAt),
            isNull(parentUser.deletedAt),
          ),
        )
        .orderBy(asc(parentUser.name)),
      db
        .select({
          groupId: groups.id,
          groupName: groups.name,
          courseId: courses.id,
          courseTitle: courses.title,
          teacherId: teacherUser.id,
          teacherName: teacherUser.name,
          joinedAt: groupStudents.joinedAt,
        })
        .from(groupStudents)
        .innerJoin(groups, eq(groupStudents.groupId, groups.id))
        .innerJoin(courses, eq(groups.courseId, courses.id))
        .innerJoin(teacherUser, eq(courses.teacherId, teacherUser.id))
        .where(
          and(
            eq(groupStudents.studentId, studentId),
            isNull(groups.deletedAt),
            isNull(courses.deletedAt),
          ),
        )
        .orderBy(desc(groupStudents.joinedAt)),
    ]);

    const courseIds = [...new Set(groupRows.map((row) => row.courseId))];
    const groupIds = [...new Set(groupRows.map((row) => row.groupId))];
    const lessonRows = courseIds.length
      ? await db
          .select({ id: lessons.id, courseId: modules.courseId, groupId: lessons.groupId })
          .from(lessons)
          .innerJoin(modules, eq(lessons.moduleId, modules.id))
          .where(
            and(
              inArray(modules.courseId, courseIds),
              groupIds.length
                ? or(isNull(lessons.groupId), inArray(lessons.groupId, groupIds))
                : isNull(lessons.groupId),
            ),
          )
      : [];

    const [hiddenLessonRows, attendanceRecords, [quiz]] = await Promise.all([
      groupIds.length && lessonRows.length
        ? db
            .select({
              groupId: groupLessonAccess.groupId,
              lessonId: groupLessonAccess.lessonId,
            })
            .from(groupLessonAccess)
            .where(
              and(
                inArray(groupLessonAccess.groupId, groupIds),
                eq(groupLessonAccess.isHidden, true),
                inArray(
                  groupLessonAccess.lessonId,
                  lessonRows.map((r) => r.id),
                ),
              ),
            )
        : Promise.resolve([]),
      lessonRows.length
        ? db
            .select({
              lessonId: lessonAttendance.lessonId,
              isPresent: lessonAttendance.isPresent,
            })
            .from(lessonAttendance)
            .where(
              and(
                eq(lessonAttendance.studentId, studentId),
                inArray(
                  lessonAttendance.lessonId,
                  lessonRows.map((row) => row.id),
                ),
              ),
            )
        : Promise.resolve([]),
      db
        .select({
          attempts: count(),
          score: sum(quizAttempts.score),
          maxScore: sum(quizAttempts.maxScore),
        })
        .from(quizAttempts)
        .where(eq(quizAttempts.studentId, studentId)),
    ]);
    const hiddenByGroup = new Set(hiddenLessonRows.map((r) => `${r.groupId}:${r.lessonId}`));
    const attendanceByLesson = new Map(
      attendanceRecords.map((row) => [row.lessonId, row.isPresent]),
    );
    const quizMax = Number(quiz?.maxScore ?? 0);

    return serializeAdminStudentProfile({
      ...student,
      parents,
      groups: groupRows.map((group) => {
        const visibleLessons = lessonRows.filter(
          (lesson) =>
            lesson.courseId === group.courseId &&
            (lesson.groupId === null || lesson.groupId === group.groupId) &&
            !hiddenByGroup.has(`${group.groupId}:${lesson.id}`),
        );
        let marked = 0;
        let present = 0;
        for (const lesson of visibleLessons) {
          const isPresent = attendanceByLesson.get(lesson.id);
          if (isPresent !== undefined) {
            marked++;
            if (isPresent) present++;
          }
        }
        return {
          ...group,
          attendancePercent: marked ? Math.round((present / marked) * 100) : 0,
        };
      }),
      quiz: {
        attempts: Number(quiz?.attempts ?? 0),
        averagePercent: quizMax
          ? Math.round((Number(quiz?.score ?? 0) / quizMax) * 100)
          : 0,
      },
    });
  }

  async removeStudentFromGroup(studentId: string, groupId: string) {
    const [membership] = await db
      .select({ id: groupStudents.id, teacherId: courses.teacherId })
      .from(groupStudents)
      .innerJoin(groups, eq(groupStudents.groupId, groups.id))
      .innerJoin(courses, eq(groups.courseId, courses.id))
      .where(
        and(
          eq(groupStudents.studentId, studentId),
          eq(groupStudents.groupId, groupId),
          isNull(groups.deletedAt),
          isNull(courses.deletedAt),
        ),
      );
    if (!membership) throw new NotFoundException('Enrollment not found');
    await db
      .delete(groupStudents)
      .where(
        and(eq(groupStudents.studentId, studentId), eq(groupStudents.groupId, groupId)),
      );
    await this.entitlements.invalidateCache(membership.teacherId);
    return { ok: true };
  }

  async moveStudentGroup(studentId: string, fromGroupId: string, toGroupId: string) {
    const [toGroup] = await db
      .select({ id: groups.id, isActive: groups.isActive, teacherId: courses.teacherId })
      .from(groups)
      .innerJoin(courses, eq(groups.courseId, courses.id))
      .where(
        and(eq(groups.id, toGroupId), isNull(groups.deletedAt), isNull(courses.deletedAt)),
      );
    if (!toGroup) throw new NotFoundException('Target group not found');
    if (!toGroup.isActive) throw new BadRequestException('Group is inactive');
    if (fromGroupId === toGroupId) return { ok: true };
    const [membership] = await db
      .select({ id: groupStudents.id, teacherId: courses.teacherId })
      .from(groupStudents)
      .innerJoin(groups, eq(groupStudents.groupId, groups.id))
      .innerJoin(courses, eq(groups.courseId, courses.id))
      .where(
        and(
          eq(groupStudents.studentId, studentId),
          eq(groupStudents.groupId, fromGroupId),
        ),
      );
    if (!membership) throw new NotFoundException('Enrollment not found');
    await this.adminEnroll(studentId, toGroupId);
    await db
      .delete(groupStudents)
      .where(
        and(eq(groupStudents.studentId, studentId), eq(groupStudents.groupId, fromGroupId)),
      );
    await this.entitlements.invalidateCache(membership.teacherId);
    if (toGroup.teacherId !== membership.teacherId) {
      await this.entitlements.invalidateCache(toGroup.teacherId);
    }
    return { ok: true };
  }

  async moveStudent(studentId: string, fromGroupId: string, toGroupId: string) {
    return this.moveStudentGroup(studentId, fromGroupId, toGroupId);
  }

  async listParents(
    filters: {
      search?: string;
      name?: string;
      phone?: string;
      status?: 'ACTIVE' | 'SUSPENDED';
      deleted?: string;
      page?: string;
      limit?: string;
    },
    res?: Response,
  ) {
    const { page, limit, offset } = parsePagination(filters);
    const deleted = filters.deleted === 'true';
    const conditions = [
      eq(users.role, 'PARENT'),
      deleted ? isNotNull(users.deletedAt) : isNull(users.deletedAt),
    ];
    if (filters.status === 'ACTIVE') conditions.push(eq(users.isActive, true));
    if (filters.status === 'SUSPENDED') conditions.push(eq(users.isActive, false));
    if (filters.name) conditions.push(ilike(users.name, `%${filters.name}%`));
    if (filters.phone) conditions.push(ilike(users.phoneNumber, `%${filters.phone}%`));
    if (filters.search) {
      conditions.push(
        or(
          ilike(users.name, `%${filters.search}%`),
          ilike(users.email, `%${filters.search}%`),
          ilike(users.phoneNumber, `%${filters.search}%`),
        )!,
      );
    }
    const whereClause = and(...conditions);
    const [[totalRow], parents] = await Promise.all([
      db.select({ total: count() }).from(users).where(whereClause),
      db
        .select({
          id: users.id,
          name: users.name,
          email: users.email,
          phoneNumber: users.phoneNumber,
          isActive: users.isActive,
          createdAt: users.createdAt,
          deletedAt: users.deletedAt,
        })
        .from(users)
        .where(whereClause)
        .orderBy(desc(users.createdAt))
        .limit(limit)
        .offset(offset),
    ]);
    setPaginationHeaders(res, { total: Number(totalRow?.total ?? 0), page, limit });
    const parentIds = parents.map((p) => p.id);
    const links = parentIds.length
      ? await db
          .select({
            parentId: parentStudents.parentId,
            id: users.id,
            name: users.name,
            email: users.email,
          })
          .from(parentStudents)
          .innerJoin(users, eq(parentStudents.studentId, users.id))
          .where(
            and(
              inArray(parentStudents.parentId, parentIds),
              isNull(parentStudents.deletedAt),
              isNull(users.deletedAt),
            ),
          )
      : [];
    return parents.map((p) =>
      serializeAdminParentRow({
        ...p,
        children: links
          .filter((l) => l.parentId === p.id)
          .map(({ parentId: _parentId, ...child }) => child),
      }),
    );
  }

  async updateParent(parentId: string, dto: { name?: string; phoneNumber?: string }) {
    const [parent] = await db
      .select()
      .from(users)
      .where(and(eq(users.id, parentId), eq(users.role, 'PARENT')));
    if (!parent || parent.deletedAt) throw new NotFoundException('Parent not found');
    const patch: Partial<typeof users.$inferInsert> = {};
    if (dto.name !== undefined) patch.name = dto.name;
    if (dto.phoneNumber !== undefined) {
      if (!dto.phoneNumber) throw new BadRequestException('Phone number cannot be cleared');
      patch.phoneNumber = dto.phoneNumber;
      if (isSyntheticEmail(parent.email)) {
        patch.email = buildSyntheticEmail(dto.phoneNumber);
      }
    }
    const [updated] = await db
      .update(users)
      .set({ ...patch, updatedAt: new Date() })
      .where(eq(users.id, parentId))
      .returning()
      .catch((error) => {
        if (error?.code === '23505') throw new ConflictException('Phone number already in use');
        throw error;
      });
    return serializeUser(updated);
  }

  async parentProfile(parentId: string) {
    const [parent] = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        phoneNumber: users.phoneNumber,
        isActive: users.isActive,
        createdAt: users.createdAt,
        deletedAt: users.deletedAt,
      })
      .from(users)
      .where(and(eq(users.id, parentId), eq(users.role, 'PARENT')));
    if (!parent) throw new NotFoundException('Parent not found');

    const [children, reports] = await Promise.all([
      db
        .select({
          id: users.id,
          name: users.name,
          email: users.email,
          phoneNumber: users.phoneNumber,
          gradeName: grades.name,
        })
        .from(parentStudents)
        .innerJoin(users, eq(parentStudents.studentId, users.id))
        .leftJoin(grades, eq(users.gradeId, grades.id))
        .where(
          and(
            eq(parentStudents.parentId, parentId),
            isNull(parentStudents.deletedAt),
            isNull(users.deletedAt),
          ),
        )
        .orderBy(asc(users.name)),
      db
        .select({
          id: parentReports.id,
          studentId: parentReports.studentId,
          studentName: users.name,
          message: parentReports.message,
          createdAt: parentReports.createdAt,
        })
        .from(parentReports)
        .innerJoin(users, eq(parentReports.studentId, users.id))
        .where(eq(parentReports.parentId, parentId))
        .orderBy(desc(parentReports.createdAt))
        .limit(50),
    ]);

    const recipients = [parent.phoneNumber, parent.email].filter(
      (value): value is string => Boolean(value),
    );
    const deliveredReports = recipients.length
      ? await db
          .select({
            id: notifications.id,
            channel: notifications.channel,
            type: notifications.type,
            recipient: notifications.recipient,
            message: notifications.message,
            status: notifications.status,
            createdAt: notifications.createdAt,
          })
          .from(notifications)
          .where(or(...recipients.map((recipient) => eq(notifications.recipient, recipient))))
          .orderBy(desc(notifications.createdAt))
          .limit(50)
      : [];

    return serializeAdminParentProfile({
      ...parent,
      children: children.map(serializeAdminParentChild),
      feedback: reports.map(serializeAdminParentReport),
      deliveredReports: deliveredReports.map(serializeAdminDeliveredReport),
    });
  }

  async linkParentChild(parentId: string, studentId: string) {
    const [parent] = await db
      .select({ id: users.id })
      .from(users)
      .where(
        and(eq(users.id, parentId), eq(users.role, 'PARENT'), isNull(users.deletedAt)),
      );
    if (!parent) throw new NotFoundException('Parent not found');
    const [student] = await db
      .select({ id: users.id })
      .from(users)
      .where(
        and(eq(users.id, studentId), eq(users.role, 'STUDENT'), isNull(users.deletedAt)),
      );
    if (!student) throw new NotFoundException('Student not found');
    await db
      .insert(parentStudents)
      .values({ parentId, studentId })
      .onConflictDoUpdate({
        target: [parentStudents.parentId, parentStudents.studentId],
        set: { deletedAt: null },
      });
    return { ok: true };
  }

  async listParentLinks(
    filters: { deleted?: string; page?: string; limit?: string } = {},
    res?: Response,
  ) {
    const { page, limit, offset } = parsePagination(filters);
    const parent = alias(users, 'parent_user');
    const student = alias(users, 'student_user');
    const whereClause =
      filters.deleted === 'true'
        ? isNotNull(parentStudents.deletedAt)
        : isNull(parentStudents.deletedAt);
    const [[totalRow], rows] = await Promise.all([
      db
        .select({ total: count() })
        .from(parentStudents)
        .innerJoin(parent, eq(parentStudents.parentId, parent.id))
        .innerJoin(student, eq(parentStudents.studentId, student.id))
        .where(whereClause),
      db
        .select({
          parentId: parentStudents.parentId,
          parentName: parent.name,
          studentId: parentStudents.studentId,
          studentName: student.name,
          deletedAt: parentStudents.deletedAt,
        })
        .from(parentStudents)
        .innerJoin(parent, eq(parentStudents.parentId, parent.id))
        .innerJoin(student, eq(parentStudents.studentId, student.id))
        .where(whereClause)
        .orderBy(asc(parent.name), asc(student.name))
        .limit(limit)
        .offset(offset),
    ]);
    setPaginationHeaders(res, { total: Number(totalRow?.total ?? 0), page, limit });
    return rows.map(serializeAdminParentLink);
  }

  async deleteParentLink(parentId: string, studentId: string) {
    const [link] = await db
      .select()
      .from(parentStudents)
      .where(
        and(eq(parentStudents.parentId, parentId), eq(parentStudents.studentId, studentId)),
      );
    if (!link || link.deletedAt) throw new NotFoundException('Parent link not found');
    await db
      .update(parentStudents)
      .set({ deletedAt: new Date() })
      .where(
        and(eq(parentStudents.parentId, parentId), eq(parentStudents.studentId, studentId)),
      );
    return { ok: true };
  }

  async restoreParentLink(parentId: string, studentId: string) {
    const [link] = await db
      .select()
      .from(parentStudents)
      .where(
        and(eq(parentStudents.parentId, parentId), eq(parentStudents.studentId, studentId)),
      );
    if (!link || !link.deletedAt) throw new NotFoundException('Deleted parent link not found');
    await db
      .update(parentStudents)
      .set({ deletedAt: null })
      .where(
        and(eq(parentStudents.parentId, parentId), eq(parentStudents.studentId, studentId)),
      );
    return { ok: true };
  }

  async adminEnroll(studentId: string, groupId: string) {
    const [groupData] = await db
      .select({ group: groups, teacherId: courses.teacherId })
      .from(groups)
      .innerJoin(courses, eq(groups.courseId, courses.id))
      .where(
        and(eq(groups.id, groupId), isNull(groups.deletedAt), isNull(courses.deletedAt)),
      );
    if (!groupData) throw new NotFoundException('Group not found');
    const group = groupData.group;
    if (!group.isActive) throw new BadRequestException('Group is inactive');
    const [user] = await db.select().from(users).where(eq(users.id, studentId));
    if (!user || user.deletedAt) throw new NotFoundException('Student not found');
    const added = await db
      .insert(groupStudents)
      .values({ groupId, studentId })
      .onConflictDoNothing()
      .returning({ id: groupStudents.id });
    if (added.length) {
      await this.entitlements.invalidateCache(groupData.teacherId);
      await this.entitlements.checkAndUnlockReferralReward(groupData.teacherId);
      const message = `تم تسجيلك في «${group.name}» بنجاح 🎉`;
      await this.notifications.sendWhatsApp(user.phoneNumber ?? '', message, 'TEACHER');
      await this.notifications.sendInApp(studentId, message, 'TEACHER');
      const parents = await db
        .select({ id: parentStudents.parentId })
        .from(parentStudents)
        .where(
          and(eq(parentStudents.studentId, studentId), isNull(parentStudents.deletedAt)),
        );
      await Promise.all(
        parents.map((p) =>
          this.notifications.sendInApp(
            p.id,
            `تم تسجيل ${user.name} في «${group.name}»`,
            'PARENT',
          ),
        ),
      );
    }
    return { ok: true };
  }
}

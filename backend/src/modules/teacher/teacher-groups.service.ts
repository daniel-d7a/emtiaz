import {
  BadRequestException,
  ForbiddenException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  type OnModuleInit,
} from '@nestjs/common';
import { and, asc, desc, eq, ilike, inArray, isNull, ne, or, sql, type SQL } from 'drizzle-orm';
import { randomInt } from 'crypto';
import { db } from '../../db';
import { auth } from '../../auth/auth';
import { logger } from '../../lib/logger';
import { buildSyntheticEmail } from '../../lib/synthetic-email';
import { ENTRY_ALPHABET, genJoinCode, generateUniqueMonitoringCode } from '../../lib/group-join';
import { serializeAttachment, serializeGroup, serializeLesson, serializeQuiz } from '../../lib/serializers';
import type {
  PaginatedEntryCodeUsages,
  SentResponse,
  StudentSearchResult,
  TeacherEntryCodes,
  TeacherPacing,
  TeacherRoster,
} from '../../../shared/api';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationDispatcherService } from '../notifications/notification-dispatcher.service';
import { TeacherEntitlementsService } from './teacher-entitlements.service';
import { AdminService } from '../admin/admin.service';
import { UsageService } from '../analytics/usage.service';
import { JobsService } from '../jobs/jobs.service';
import {
  courses,
  groupEntryCodeUses,
  groupEntryCodes,
  groupLessonAccess,
  groupQuizAccess,
  groupStudents,
  groups,
  lessonAttachments,
  lessonCompletions,
  lessons,
  modules,
  parentStudents,
  quizzes,
  users,
} from '../../db/schema';
import {
  assertCourseAccess,
  assertOwnsGroup,
  createGroupExtraLesson,
  type TeacherActor,
} from './teacher-access';

export { createGroupExtraLesson };

const genEntryCode = () =>
  Array.from({ length: 8 }, () => ENTRY_ALPHABET[randomInt(ENTRY_ALPHABET.length)]).join('');

export const JOB_GROUP_ANNOUNCEMENT = 'group-announcement';
export const JOB_BULK_ENROLLMENT_NOTIFY = 'bulk-enrollment-notify';

/** Manages teacher groups, entry codes, pacing/visibility, rosters, enrollment, and announcements. */
@Injectable()
export class TeacherGroupsService implements OnModuleInit {
  constructor(
    private readonly notifications: NotificationsService,
    private readonly entitlementsService: TeacherEntitlementsService,
    @Inject(forwardRef(() => AdminService))
    private readonly admin: AdminService,
    private readonly usage: UsageService,
    @Optional() private readonly jobs?: JobsService,
    @Optional() private readonly dispatcher?: NotificationDispatcherService,
  ) {}

  onModuleInit() {
    this.jobs?.registerHandler(
      JOB_GROUP_ANNOUNCEMENT,
      (data: { studentIds: string[]; parentIds: string[]; text: string }) =>
        this.processAnnouncement(data),
    );
    this.jobs?.registerHandler(
      JOB_BULK_ENROLLMENT_NOTIFY,
      (data: { groupId: string; studentIds: string[] }) =>
        this.processBulkEnrollmentNotifications(data),
    );
  }

  async entryCodes(user: TeacherActor, groupId: string): Promise<TeacherEntryCodes> {
    const { group } = await assertOwnsGroup(user, groupId);
    const codes = await db
      .select()
      .from(groupEntryCodes)
      .where(eq(groupEntryCodes.groupId, groupId))
      .orderBy(desc(groupEntryCodes.createdAt));
    const uses = codes.length
      ? await db
          .select({
            entryCodeId: groupEntryCodeUses.entryCodeId,
            studentId: groupEntryCodeUses.studentId,
            name: users.name,
            phoneNumber: users.phoneNumber,
            usedAt: groupEntryCodeUses.usedAt,
          })
          .from(groupEntryCodeUses)
          .innerJoin(users, eq(groupEntryCodeUses.studentId, users.id))
          .where(inArray(groupEntryCodeUses.entryCodeId, codes.map((code) => code.id)))
          .orderBy(desc(groupEntryCodeUses.usedAt))
      : [];
    return {
      group: serializeGroup(group),
      codes: codes.map((code) => ({
        id: code.id,
        groupId: code.groupId,
        code: code.code,
        maxUses: code.maxUses,
        usedCount: code.usedCount,
        usedUp: code.usedCount >= code.maxUses,
        createdAt: code.createdAt.toISOString(),
        uses: uses
          .filter((use) => use.entryCodeId === code.id)
          .map(({ studentId, name, phoneNumber, usedAt }) => ({
            studentId,
            name,
            phoneNumber,
            usedAt: usedAt.toISOString(),
          })),
      })),
    };
  }

  async entryCodeUsages(
    user: TeacherActor,
    groupId: string,
    codeId: string,
    params: { page?: number; limit?: number; q?: string },
  ): Promise<PaginatedEntryCodeUsages> {
    const { group } = await assertOwnsGroup(user, groupId);
    const [code] = await db
      .select()
      .from(groupEntryCodes)
      .where(and(eq(groupEntryCodes.id, codeId), eq(groupEntryCodes.groupId, groupId)))
      .limit(1);
    if (!code) {
      throw new NotFoundException('Entry code not found');
    }

    const page = Math.max(1, params.page ?? 1);
    const limit = Math.min(100, Math.max(1, params.limit ?? 20));
    const offset = (page - 1) * limit;

    const conditions: SQL[] = [eq(groupEntryCodeUses.entryCodeId, code.id)];
    const q = params.q?.trim();
    if (q) {
      const escaped = q.replace(/[\\%_]/g, '\\$&');
      const pattern = `%${escaped}%`;
      conditions.push(or(ilike(users.name, pattern), ilike(users.phoneNumber, pattern))!);
    }

    const whereCond = and(...conditions);

    const [rows, [countRow]] = await Promise.all([
      db
        .select({
          studentId: groupEntryCodeUses.studentId,
          name: users.name,
          phoneNumber: users.phoneNumber,
          usedAt: groupEntryCodeUses.usedAt,
        })
        .from(groupEntryCodeUses)
        .innerJoin(users, eq(groupEntryCodeUses.studentId, users.id))
        .where(whereCond)
        .orderBy(desc(groupEntryCodeUses.usedAt), asc(users.name))
        .limit(limit)
        .offset(offset),
      db
        .select({ total: sql<number>`count(*)::int` })
        .from(groupEntryCodeUses)
        .innerJoin(users, eq(groupEntryCodeUses.studentId, users.id))
        .where(whereCond),
    ]);

    const total = countRow?.total ?? 0;

    return {
      group: { id: group.id, name: group.name },
      code: {
        id: code.id,
        code: code.code,
        maxUses: code.maxUses,
        usedCount: code.usedCount,
        usedUp: code.usedCount >= code.maxUses,
        createdAt: code.createdAt.toISOString(),
      },
      items: rows.map(({ studentId, name, phoneNumber, usedAt }) => ({
        studentId,
        name,
        phoneNumber,
        usedAt: usedAt.toISOString(),
      })),
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  async createEntryCode(user: TeacherActor, groupId: string, maxUses: number) {
    const { group } = await assertOwnsGroup(user, groupId);
    await this.entitlementsService.assertCanCreateEntryCode(user.id, maxUses);
    let code = genEntryCode();
    for (let i = 0; i < 5; i++) {
      const duplicate = await db
        .select({ id: groupEntryCodes.id })
        .from(groupEntryCodes)
        .where(eq(groupEntryCodes.code, code))
        .limit(1);
      if (!duplicate.length) break;
      code = genEntryCode();
    }
    const [created] = await db
      .insert(groupEntryCodes)
      .values({ groupId, code, maxUses })
      .returning();
    await this.admin.audit(user.id, 'entry_code.generate', 'group', groupId, {
      code: created.code,
      maxUses,
    });
    return {
      group: serializeGroup(group),
      code: {
        id: created.id,
        groupId: created.groupId,
        code: created.code,
        maxUses: created.maxUses,
        usedCount: created.usedCount,
        usedUp: false,
        createdAt: created.createdAt.toISOString(),
        uses: [],
      },
    };
  }

  private async fallbackGroupName(courseId: string, groupId?: string) {
    const [course] = await db
      .select({ title: courses.title })
      .from(courses)
      .where(eq(courses.id, courseId));
    const rows = await db
      .select({ id: groups.id, name: groups.name })
      .from(groups)
      .where(and(eq(groups.courseId, courseId), isNull(groups.deletedAt)));
    const index = groupId ? rows.findIndex((row) => row.id === groupId) : -1;
    let n = index >= 0 ? index + 1 : rows.length + 1;
    const used = new Set(rows.filter((row) => row.id !== groupId).map((row) => row.name));
    let name = `${course?.title ?? ''}-${n}`;
    while (used.has(name)) {
      n += 1;
      name = `${course?.title ?? ''}-${n}`;
    }
    return name;
  }

  async addGroup(
    user: TeacherActor,
    courseId: string,
    dto: {
      name: string;
      days?: string | null;
      time?: string | null;
      students?: Array<{ name: string; phoneNumber: string }>;
      requiresEntryCode?: boolean;
    },
  ) {
    const course = await assertCourseAccess(user, courseId);
    if (dto.students?.length) {
      await this.entitlementsService.assertCanAddStudents(
        user.id,
        dto.students.map((s) => s.phoneNumber),
      );
    }
    let joinCode = genJoinCode();
    for (let i = 0; i < 5; i++) {
      const dupe = await db.select().from(groups).where(eq(groups.joinCode, joinCode)).limit(1);
      if (!dupe.length) break;
      joinCode = genJoinCode();
    }
    const [group] = await db
      .insert(groups)
      .values({
        courseId,
        name: dto.name.trim() || (await this.fallbackGroupName(course.id)),
        days: dto.days?.trim() || null,
        time: dto.time?.trim() || null,
        joinCode,
        requiresEntryCode: dto.requiresEntryCode ?? true,
      })
      .returning();
    if (dto.students?.length) {
      try {
        await this.bulkAddStudents(user, group.id, dto.students);
      } catch (error) {
        await db.delete(groups).where(eq(groups.id, group.id));
        throw error;
      }
    }
    await this.entitlementsService.invalidateCache(course.teacherId);
    await this.admin.audit(user.id, 'group.create', 'group', group.id, {
      courseId,
      name: group.name,
    });
    await this.usage.track({
      userId: user.id,
      role: user.role,
      event: 'teacher.group_created',
      entityId: group.id,
      metadata: { courseId },
    });
    return serializeGroup(group);
  }

  async updateGroup(
    user: TeacherActor,
    groupId: string,
    dto: {
      name?: string;
      days?: string | null;
      time?: string | null;
      isActive?: boolean;
      joinCode?: string;
      whatsappMessage?: string | null;
      requiresEntryCode?: boolean;
    },
  ) {
    const { group, course } = await assertOwnsGroup(user, groupId);
    if (dto.isActive === true && !group.isActive) {
      await this.entitlementsService.assertCanReactivateGroup(user.id, groupId);
    }
    const patch: Partial<typeof groups.$inferInsert> = {};
    if (dto.name !== undefined) {
      patch.name = dto.name.trim() || (await this.fallbackGroupName(course.id, groupId));
    }
    if (dto.days !== undefined) patch.days = dto.days?.trim() || null;
    if (dto.time !== undefined) patch.time = dto.time?.trim() || null;
    if (dto.isActive !== undefined) patch.isActive = dto.isActive;
    if (dto.whatsappMessage !== undefined) {
      patch.whatsappMessage = dto.whatsappMessage?.trim() || null;
    }
    if (dto.requiresEntryCode !== undefined) {
      patch.requiresEntryCode = dto.requiresEntryCode;
    }
    if (dto.joinCode !== undefined) {
      const joinCode = dto.joinCode.trim().toUpperCase();
      const duplicate = await db
        .select({ id: groups.id })
        .from(groups)
        .where(and(eq(groups.joinCode, joinCode), ne(groups.id, groupId)))
        .limit(1);
      if (duplicate.length) {
        throw new BadRequestException('Join code is already in use');
      }
      patch.joinCode = joinCode;
    }
    const [updated] = await db
      .update(groups)
      .set(patch)
      .where(eq(groups.id, groupId))
      .returning();
    await this.entitlementsService.invalidateCache(course.teacherId);
    await this.admin.audit(user.id, 'group.update', 'group', groupId, {
      courseId: course.id,
      name: updated.name,
    });
    return serializeGroup(updated);
  }

  async groupPacing(user: TeacherActor, groupId: string): Promise<TeacherPacing> {
    const { course, group } = await assertOwnsGroup(user, groupId);
    const mods = await db
      .select()
      .from(modules)
      .where(eq(modules.courseId, course.id))
      .orderBy(asc(modules.displayOrder));
    const allLessons = mods.length
      ? await db
          .select()
          .from(lessons)
          .where(
            and(
              inArray(lessons.moduleId, mods.map((m) => m.id)),
              or(isNull(lessons.groupId), eq(lessons.groupId, groupId)),
            ),
          )
          .orderBy(asc(lessons.displayOrder), asc(lessons.createdAt), asc(lessons.id))
      : [];
    const accessRows = await db
      .select()
      .from(groupLessonAccess)
      .where(eq(groupLessonAccess.groupId, groupId));
    const lessonIds = allLessons.map((lesson) => lesson.id);
    const modIds = mods.map((module) => module.id);
    const quizTargets = [
      eq(quizzes.courseId, course.id),
      ...(modIds.length ? [inArray(quizzes.moduleId, modIds)] : []),
      ...(lessonIds.length ? [inArray(quizzes.lessonId, lessonIds)] : []),
    ];
    const quizRows = await db.select().from(quizzes).where(or(...quizTargets));
    const quizAccessRows = quizRows.length
      ? await db
          .select()
          .from(groupQuizAccess)
          .where(
            and(
              eq(groupQuizAccess.groupId, groupId),
              inArray(groupQuizAccess.quizId, quizRows.map((quiz) => quiz.id)),
            ),
          )
      : [];
    const orderedQuizzes: Array<{
      quiz: (typeof quizRows)[number];
      scope: 'course' | 'module' | 'lesson';
      contextTitle: string;
    }> = [];
    const byOrder = (a: (typeof quizRows)[number], b: (typeof quizRows)[number]) =>
      a.displayOrder - b.displayOrder || a.id.localeCompare(b.id);
    quizRows
      .filter((quiz) => quiz.courseId === course.id)
      .sort(byOrder)
      .forEach((quiz) =>
        orderedQuizzes.push({ quiz, scope: 'course', contextTitle: course.title }),
      );
    for (const mod of mods) {
      quizRows
        .filter((quiz) => quiz.moduleId === mod.id)
        .sort(byOrder)
        .forEach((quiz) =>
          orderedQuizzes.push({ quiz, scope: 'module', contextTitle: mod.title }),
        );
      for (const lesson of allLessons.filter((row) => row.moduleId === mod.id)) {
        quizRows
          .filter((quiz) => quiz.lessonId === lesson.id)
          .sort(byOrder)
          .forEach((quiz) =>
            orderedQuizzes.push({ quiz, scope: 'lesson', contextTitle: lesson.title }),
          );
      }
    }
    const extraLessonIds = allLessons
      .filter((lesson) => lesson.groupId === groupId)
      .map((lesson) => lesson.id);
    const extraAttachments = extraLessonIds.length
      ? await db
          .select()
          .from(lessonAttachments)
          .where(
            and(
              inArray(lessonAttachments.lessonId, extraLessonIds),
              or(isNull(lessonAttachments.groupId), eq(lessonAttachments.groupId, groupId)),
            ),
          )
          .orderBy(asc(lessonAttachments.createdAt))
      : [];
    const attachmentsByLessonId = new Map<string, ReturnType<typeof serializeAttachment>[]>();
    for (const att of extraAttachments) {
      const list = attachmentsByLessonId.get(att.lessonId) ?? [];
      list.push(serializeAttachment(att));
      attachmentsByLessonId.set(att.lessonId, list);
    }
    const modTitleById = new Map(mods.map((m) => [m.id, m.title]));
    return {
      group: serializeGroup(group),
      modules: mods.map((m) => ({ id: m.id, title: m.title, displayOrder: m.displayOrder })),
      lessons: allLessons.map((lesson) => {
        const row = accessRows.find((access) => access.lessonId === lesson.id);
        return {
          ...serializeLesson(lesson),
          groupId: lesson.groupId ?? null,
          moduleId: lesson.moduleId,
          moduleTitle: modTitleById.get(lesson.moduleId) ?? '',
          unlocked: row ? row.isUnlocked : group.unlockAllByDefault,
          overridden: !!row,
          hidden: row?.isHidden ?? false,
          ...(lesson.groupId === groupId
            ? { attachments: attachmentsByLessonId.get(lesson.id) ?? [] }
            : {}),
        };
      }),
      quizzes: orderedQuizzes.map(({ quiz, scope, contextTitle }) => ({
        ...serializeQuiz(quiz),
        scope,
        contextTitle,
        hidden:
          quizAccessRows.find((access) => access.quizId === quiz.id)?.isHidden ?? false,
      })),
    };
  }

  async createGroupLesson(
    user: TeacherActor,
    groupId: string,
    dto: { title: string; content?: string | null; moduleId?: string | null },
  ) {
    const { course, group } = await assertOwnsGroup(user, groupId);
    const { lesson, module: mod, autoCreatedModule } = await createGroupExtraLesson({
      courseId: course.id,
      groupId,
      title: dto.title,
      content: dto.content,
      moduleId: dto.moduleId,
    });
    await this.admin.audit(user.id, 'lesson.create', 'lesson', lesson.id, {
      groupId,
      moduleId: mod.id,
      title: lesson.title,
      isGroupExtra: true,
      autoCreatedModule,
    });
    return {
      ...serializeLesson(lesson),
      groupId: lesson.groupId ?? null,
      moduleId: lesson.moduleId,
      moduleTitle: mod.title,
      unlocked: group.unlockAllByDefault,
      overridden: false,
      hidden: false,
    };
  }

  async updateGroupLesson(
    user: TeacherActor,
    groupId: string,
    lessonId: string,
    dto: { title?: string; content?: string | null; moduleId?: string },
  ) {
    const { course, group } = await assertOwnsGroup(user, groupId);
    const [lesson] = await db.select().from(lessons).where(eq(lessons.id, lessonId));
    if (!lesson) throw new NotFoundException('Lesson not found');
    const [currentMod] = await db.select().from(modules).where(eq(modules.id, lesson.moduleId));
    if (!currentMod || currentMod.courseId !== course.id) {
      throw new ForbiddenException('Lesson not in this course');
    }
    if (lesson.groupId === null) {
      throw new ForbiddenException('Cannot modify master course lesson from a group endpoint');
    }
    if (lesson.groupId !== groupId) {
      throw new ForbiddenException('Lesson belongs to another group');
    }

    const { updated, targetMod } = await db.transaction(async (tx) => {
      let nextMod = currentMod;
      const patch: Partial<typeof lessons.$inferInsert> = {};
      if (dto.title !== undefined) patch.title = dto.title.trim();
      if (dto.content !== undefined) patch.content = dto.content?.trim() || null;

      if (dto.moduleId !== undefined && dto.moduleId !== lesson.moduleId) {
        const [foundMod] = await tx
          .select()
          .from(modules)
          .where(eq(modules.id, dto.moduleId))
          .limit(1);
        if (!foundMod) throw new NotFoundException('Module not found');
        if (foundMod.courseId !== course.id) {
          throw new ForbiddenException('Module does not belong to this course');
        }
        nextMod = foundMod;
        const [existingLessons, existingQuizzes] = await Promise.all([
          tx
            .select({ displayOrder: lessons.displayOrder })
            .from(lessons)
            .where(eq(lessons.moduleId, nextMod.id)),
          tx
            .select({ displayOrder: quizzes.displayOrder })
            .from(quizzes)
            .where(eq(quizzes.moduleId, nextMod.id)),
        ]);
        patch.moduleId = nextMod.id;
        patch.displayOrder =
          Math.max(
            -1,
            ...existingLessons.map((l) => l.displayOrder),
            ...existingQuizzes.map((q) => q.displayOrder),
          ) + 1;
      }

      const [row] = Object.keys(patch).length
        ? await tx.update(lessons).set(patch).where(eq(lessons.id, lessonId)).returning()
        : [lesson];
      return { updated: row, targetMod: nextMod };
    });

    const [accessRow] = await db
      .select()
      .from(groupLessonAccess)
      .where(
        and(eq(groupLessonAccess.groupId, groupId), eq(groupLessonAccess.lessonId, lessonId)),
      )
      .limit(1);

    await this.admin.audit(user.id, 'lesson.update', 'lesson', lessonId, {
      groupId,
      moduleId: targetMod.id,
      title: updated.title,
      isGroupExtra: true,
    });

    return {
      ...serializeLesson(updated),
      groupId: updated.groupId ?? null,
      moduleId: updated.moduleId,
      moduleTitle: targetMod.title,
      unlocked: accessRow ? accessRow.isUnlocked : group.unlockAllByDefault,
      overridden: !!accessRow,
      hidden: accessRow?.isHidden ?? false,
    };
  }

  async deleteGroupLesson(user: TeacherActor, groupId: string, lessonId: string) {
    const { course } = await assertOwnsGroup(user, groupId);
    const [lesson] = await db.select().from(lessons).where(eq(lessons.id, lessonId));
    if (!lesson) throw new NotFoundException('Lesson not found');
    const [mod] = await db.select().from(modules).where(eq(modules.id, lesson.moduleId));
    if (!mod || mod.courseId !== course.id) {
      throw new ForbiddenException('Lesson not in this course');
    }
    if (lesson.groupId === null) {
      throw new ForbiddenException('Cannot delete master course lesson from a group endpoint');
    }
    if (lesson.groupId !== groupId) {
      throw new ForbiddenException('Lesson belongs to another group');
    }
    await db.delete(lessons).where(eq(lessons.id, lessonId));
    await this.entitlementsService.invalidateCache(course.teacherId);
    await this.admin.audit(user.id, 'lesson.delete', 'lesson', lessonId, {
      groupId,
      moduleId: mod.id,
      title: lesson.title,
      isGroupExtra: true,
    });
    return { ok: true };
  }

  async setLessonAccess(
    user: TeacherActor,
    groupId: string,
    lessonId: string,
    dto: { isUnlocked?: boolean; isHidden?: boolean },
  ) {
    const { course, group } = await assertOwnsGroup(user, groupId);
    const [lesson] = await db.select().from(lessons).where(eq(lessons.id, lessonId));
    if (!lesson) throw new NotFoundException('Lesson not found');
    const [mod] = await db.select().from(modules).where(eq(modules.id, lesson.moduleId));
    if (mod.courseId !== course.id) {
      throw new ForbiddenException('Lesson not in this course');
    }
    if (lesson.groupId !== null && lesson.groupId !== groupId) {
      throw new ForbiddenException('Lesson belongs to another group');
    }
    const [existing] = await db
      .select()
      .from(groupLessonAccess)
      .where(
        and(eq(groupLessonAccess.groupId, groupId), eq(groupLessonAccess.lessonId, lessonId)),
      );
    const wasUnlocked = existing?.isUnlocked ?? group.unlockAllByDefault;
    const isUnlocked = dto.isUnlocked ?? existing?.isUnlocked ?? group.unlockAllByDefault;
    const isHidden = dto.isHidden ?? existing?.isHidden ?? false;
    await db
      .insert(groupLessonAccess)
      .values({ groupId, lessonId, isUnlocked, isHidden })
      .onConflictDoUpdate({
        target: [groupLessonAccess.groupId, groupLessonAccess.lessonId],
        set: { isUnlocked, isHidden },
      });
    if (!wasUnlocked && isUnlocked && !isHidden && this.dispatcher) {
      const enrolled = await db
        .select({ id: groupStudents.studentId })
        .from(groupStudents)
        .innerJoin(users, eq(groupStudents.studentId, users.id))
        .where(and(eq(groupStudents.groupId, groupId), isNull(users.deletedAt)));
      await this.dispatcher.dispatch({
        teacherId: course.teacherId,
        groupId,
        eventType: 'NEW_LECTURE',
        message: `📚 تم فتح درس جديد «${lesson.title}» في مجموعة ${group.name}`,
        recipientUserIds: enrolled.map((s) => s.id),
      });
    }
    return { ok: true };
  }

  async setQuizVisibility(
    user: TeacherActor,
    groupId: string,
    quizId: string,
    isHidden: boolean,
  ) {
    const { course } = await assertOwnsGroup(user, groupId);
    const [quiz] = await db.select().from(quizzes).where(eq(quizzes.id, quizId));
    if (!quiz) throw new NotFoundException('Quiz not found');
    let courseId = quiz.courseId;
    if (quiz.moduleId) {
      const [mod] = await db
        .select({ courseId: modules.courseId })
        .from(modules)
        .where(eq(modules.id, quiz.moduleId));
      courseId = mod?.courseId ?? null;
    } else if (quiz.lessonId) {
      const [lesson] = await db
        .select({ moduleId: lessons.moduleId, groupId: lessons.groupId })
        .from(lessons)
        .where(eq(lessons.id, quiz.lessonId));
      const [mod] = lesson
        ? await db
            .select({ courseId: modules.courseId })
            .from(modules)
            .where(eq(modules.id, lesson.moduleId))
        : [];
      courseId = mod?.courseId ?? null;
      if (courseId === course.id && lesson && lesson.groupId !== null && lesson.groupId !== groupId) {
        throw new ForbiddenException('Quiz belongs to another group');
      }
    }
    if (courseId !== course.id) throw new ForbiddenException('Quiz not in this course');
    await db
      .insert(groupQuizAccess)
      .values({ groupId, quizId, isHidden })
      .onConflictDoUpdate({
        target: [groupQuizAccess.groupId, groupQuizAccess.quizId],
        set: { isHidden },
      });
    return { ok: true };
  }

  async groupRoster(user: TeacherActor, groupId: string): Promise<TeacherRoster> {
    const { group } = await assertOwnsGroup(user, groupId);
    const roster = await db
      .select({
        studentId: users.id,
        name: users.name,
        phoneNumber: users.phoneNumber,
        joinedAt: groupStudents.joinedAt,
      })
      .from(groupStudents)
      .innerJoin(users, eq(groupStudents.studentId, users.id))
      .where(and(eq(groupStudents.groupId, groupId), isNull(users.deletedAt)));

    const mods = await db.select().from(modules).where(eq(modules.courseId, group.courseId));
    const courseLessons = mods.length
      ? await db
          .select({ id: lessons.id })
          .from(lessons)
          .where(
            and(
              inArray(lessons.moduleId, mods.map((m) => m.id)),
              or(isNull(lessons.groupId), eq(lessons.groupId, groupId)),
            ),
          )
      : [];
    const access = courseLessons.length
      ? await db
          .select()
          .from(groupLessonAccess)
          .where(
            and(
              eq(groupLessonAccess.groupId, groupId),
              inArray(groupLessonAccess.lessonId, courseLessons.map((l) => l.id)),
            ),
          )
      : [];
    const visibleLessons = courseLessons.filter(
      (lesson) => !access.find((row) => row.lessonId === lesson.id && row.isHidden),
    );
    const unlocked = visibleLessons.filter((lesson) => {
      const row = access.find((accessRow) => accessRow.lessonId === lesson.id);
      return row ? row.isUnlocked : group.unlockAllByDefault;
    });
    const completions =
      roster.length && visibleLessons.length
        ? await db
            .select({
              studentId: lessonCompletions.studentId,
              lessonId: lessonCompletions.lessonId,
            })
            .from(lessonCompletions)
            .where(
              and(
                inArray(lessonCompletions.studentId, roster.map((r) => r.studentId)),
                inArray(lessonCompletions.lessonId, visibleLessons.map((l) => l.id)),
              ),
            )
        : [];

    return {
      group: serializeGroup(group),
      students: roster.map((r) => {
        const done = completions.filter(
          (c) => c.studentId === r.studentId && unlocked.some((l) => l.id === c.lessonId),
        ).length;
        return {
          ...r,
          joinedAt: r.joinedAt.toISOString(),
          completedLessons: done,
          totalLessons: unlocked.length,
          progress: unlocked.length ? Math.round((done / unlocked.length) * 100) : 0,
        };
      }),
    };
  }

  async announce(user: TeacherActor, groupId: string, message: string): Promise<SentResponse> {
    const { group } = await assertOwnsGroup(user, groupId);
    const students = await db
      .select({ id: groupStudents.studentId })
      .from(groupStudents)
      .innerJoin(users, eq(groupStudents.studentId, users.id))
      .where(and(eq(groupStudents.groupId, groupId), isNull(users.deletedAt)));
    const studentIds = students.map((s) => s.id);
    const parents = studentIds.length
      ? await db
          .select({ id: parentStudents.parentId })
          .from(parentStudents)
          .where(
            and(
              inArray(parentStudents.studentId, studentIds),
              isNull(parentStudents.deletedAt),
            ),
          )
      : [];
    const text = `📣 ${group.name}: ${message}`;
    const parentIds = [...new Set(parents.map((p) => p.id))];
    const payload = { studentIds, parentIds, text };
    if (this.jobs) {
      await this.jobs.enqueue(JOB_GROUP_ANNOUNCEMENT, payload);
    } else {
      await this.processAnnouncement(payload);
    }
    return { sent: studentIds.length + parentIds.length };
  }

  private async processAnnouncement(data: {
    studentIds: string[];
    parentIds: string[];
    text: string;
  }) {
    await Promise.all([
      ...data.studentIds.map((id) => this.notifications.sendInApp(id, data.text, 'TEACHER')),
      ...data.parentIds.map((id) => this.notifications.sendInApp(id, data.text, 'PARENT')),
    ]);
  }

  async searchStudents(phone: string): Promise<StudentSearchResult[]> {
    return db
      .select({
        id: users.id,
        name: users.name,
        phoneNumber: users.phoneNumber,
      })
      .from(users)
      .where(
        and(
          eq(users.role, 'STUDENT'),
          eq(users.isActive, true),
          isNull(users.deletedAt),
          ilike(users.phoneNumber, `%${phone}%`),
        ),
      )
      .orderBy(asc(users.name))
      .limit(10);
  }

  async bulkAddStudents(
    user: TeacherActor,
    groupId: string,
    students: Array<{ name: string; phoneNumber: string }>,
  ) {
    const { group, course } = await assertOwnsGroup(user, groupId);
    if (!group.isActive) {
      throw new BadRequestException('Group is inactive');
    }
    await this.entitlementsService.assertCanAddStudents(
      user.id,
      students.map((s) => s.phoneNumber),
    );
    const results: Array<{ phoneNumber: string; created: boolean; enrolled: boolean }> = [];
    const newlyEnrolledStudentIds: string[] = [];
    for (const s of students) {
      let [existing] = await db
        .select()
        .from(users)
        .where(and(eq(users.phoneNumber, s.phoneNumber), isNull(users.deletedAt)));
      if (existing && existing.role !== 'STUDENT') {
        throw new BadRequestException(
          `Phone number ${s.phoneNumber} is registered to a non-student or deactivated account`,
        );
      }
      let created = false;
      if (!existing) {
        const email = buildSyntheticEmail(s.phoneNumber);
        const monitoringCode = await generateUniqueMonitoringCode();
        try {
          const data = await auth.api.signUpEmail({
            body: {
              name: s.name,
              email,
              password: s.phoneNumber.replace(/[^\d]/g, ''),
              role: 'STUDENT',
              phoneNumber: s.phoneNumber,
              monitoringCode,
            },
            returnHeaders: true,
          });
          [existing] = await db.select().from(users).where(eq(users.id, data.response.user.id));
          await db
            .update(users)
            .set({ mustChangePassword: true, monitoringCode })
            .where(eq(users.id, existing.id));
          created = true;
        } catch {
          [existing] = await db
            .select()
            .from(users)
            .where(and(eq(users.phoneNumber, s.phoneNumber), isNull(users.deletedAt)));
        }
      }
      if (!existing) {
        throw new BadRequestException(`Could not create student ${s.phoneNumber}`);
      }
      if (existing.role !== 'STUDENT' || existing.deletedAt) {
        throw new BadRequestException(
          `Phone number ${s.phoneNumber} is registered to a non-student or deactivated account`,
        );
      }
      if (!existing.monitoringCode) {
        const monitoringCode = await generateUniqueMonitoringCode();
        await db.update(users).set({ monitoringCode }).where(eq(users.id, existing.id));
        existing.monitoringCode = monitoringCode;
      }
      const enrolled = await this.enrollStudentInGroup(existing.id, group.id);
      if (enrolled) newlyEnrolledStudentIds.push(existing.id);
      results.push({ phoneNumber: s.phoneNumber, created, enrolled });
    }
    if (newlyEnrolledStudentIds.length > 0) {
      await this.entitlementsService.invalidateCache(course.teacherId);
      await this.entitlementsService.checkAndUnlockReferralReward(user.id);
      const notifyPayload = { groupId: group.id, studentIds: newlyEnrolledStudentIds };
      if (this.jobs) {
        await this.jobs.enqueue(JOB_BULK_ENROLLMENT_NOTIFY, notifyPayload);
      } else {
        await this.processBulkEnrollmentNotifications(notifyPayload);
      }
    }
    return results;
  }

  private async processBulkEnrollmentNotifications(data: {
    groupId: string;
    studentIds: string[];
  }) {
    await Promise.all(
      data.studentIds.map((studentId) => this.notifyEnrolled(studentId, data.groupId)),
    );
  }

  private async enrollStudentInGroup(
    studentId: string,
    groupId: string,
    txOrDb: Pick<typeof db, 'select' | 'insert'> = db,
  ): Promise<boolean> {
    const existing = await txOrDb
      .select()
      .from(groupStudents)
      .where(
        and(eq(groupStudents.groupId, groupId), eq(groupStudents.studentId, studentId)),
      );
    if (!existing.length) {
      await txOrDb.insert(groupStudents).values({ groupId, studentId });
      return true;
    }
    return false;
  }

  private async notifyEnrolled(studentId: string, groupId: string) {
    try {
      const [[student], [group]] = await Promise.all([
        db.select().from(users).where(eq(users.id, studentId)),
        db.select().from(groups).where(eq(groups.id, groupId)),
      ]);
      if (!student || !group) return;
      const message = `تم تسجيلك في «${group.name}» بنجاح 🎉`;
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
            `تم تسجيل ${student.name} في «${group.name}»`,
            'PARENT',
          ),
        ),
      );
    } catch (e) {
      logger.error({ err: e }, 'teacher enrollment notification failed');
    }
  }

  async moveStudent(
    user: TeacherActor,
    studentId: string,
    fromGroupId: string,
    toGroupId: string,
  ) {
    const from = await assertOwnsGroup(user, fromGroupId);
    const to = await assertOwnsGroup(user, toGroupId);
    if (!to.group.isActive) {
      throw new BadRequestException('Target group is inactive');
    }
    if (to.group.courseId !== from.group.courseId) {
      throw new ForbiddenException('Groups must be in the same course');
    }
    const enrolled = await db.transaction(async (tx) => {
      await tx
        .delete(groupStudents)
        .where(
          and(
            eq(groupStudents.groupId, fromGroupId),
            eq(groupStudents.studentId, studentId),
          ),
        );
      return this.enrollStudentInGroup(studentId, toGroupId, tx);
    });
    if (enrolled) {
      await this.notifyEnrolled(studentId, toGroupId);
    }
    await this.entitlementsService.invalidateCache(to.course.teacherId);
    return { ok: true };
  }

  async removeStudent(user: TeacherActor, groupId: string, studentId: string) {
    const { course } = await assertOwnsGroup(user, groupId);
    await db
      .delete(groupStudents)
      .where(and(eq(groupStudents.groupId, groupId), eq(groupStudents.studentId, studentId)));
    await this.entitlementsService.invalidateCache(course.teacherId);
    await this.admin.audit(user.id, 'student.remove', 'group', groupId, { studentId });
    return { ok: true };
  }
}

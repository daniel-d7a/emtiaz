import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { createHash, randomBytes } from 'node:crypto';
import {
  and,
  asc,
  countDistinct,
  eq,
  ilike,
  inArray,
  isNull,
  ne,
  or,
} from 'drizzle-orm';
import { AppConfig, config as defaultConfig } from '../../config/env';
import { db } from '../../db';
import {
  categories,
  courses,
  grades,
  groupStudents,
  groups,
  lessons,
  modules,
  questionBankItems,
  quizQuestions,
  quizzes,
  teacherClaimTokens,
  users,
} from '../../db/schema';
import { auth } from '../../auth/auth';
import { genJoinCode, generateUniqueMonitoringCode } from '../../lib/group-join';
import { buildSyntheticEmail } from '../../lib/synthetic-email';
import {
  serializeCourse,
  serializeGroup,
  serializeLesson,
  serializeModule,
  serializeQuiz,
  serializeTeacherQuizQuestion,
  serializeUser,
} from '../../lib/serializers';
import { AdminService } from '../admin/admin.service';
import { UsageService } from '../analytics/usage.service';
import { OnboardingService } from '../onboarding/onboarding.service';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_QUIZ_IMAGE_BYTES,
  StorageService,
} from '../storage/storage.service';
import { TeacherEntitlementsService } from '../teacher/teacher-entitlements.service';
import { RedisService } from '../redis/redis.service';
import { CACHE_KEYS, invalidatePublicTeacherCaches } from '../redis/cache-keys';
import type {
  AdminMcpCreateCourseDto,
  AdminMcpCreateCourseResponse,
  AdminMcpCreateExamDto,
  AdminMcpCreateExamResponse,
  AdminMcpCreateGroupDto,
  AdminMcpCreateGroupResponse,
  AdminMcpCreateTeacherDto,
  AdminMcpCreateTeacherResponse,
  AdminMcpEnrollStudentDto,
  AdminMcpEnrollStudentResponse,
  AdminMcpLoginLinkResponse,
  AdminMcpPublishTeacherDto,
  AdminMcpPublishTeacherResponse,
  AdminMcpQuizImageUploadDto,
  AdminMcpQuizImageUploadResponse,
  AdminMcpTeacherSummaryResponse,
  AdminMcpTeachersResponse,
  Country,
  QuestionType,
} from '../../../shared/api';

const CLAIM_TTL_MS = 48 * 60 * 60 * 1000;

@Injectable()
export class AdminMcpService {
  constructor(
    private readonly adminService: AdminService,
    private readonly onboardingService: OnboardingService,
    private readonly entitlementsService: TeacherEntitlementsService,
    private readonly usage: UsageService,
    private readonly storage: StorageService,
    private readonly config: AppConfig = defaultConfig,
    @Optional() private readonly redis?: RedisService,
  ) {}

  private async assertTeacher(teacherId: string) {
    const [teacher] = await db
      .select()
      .from(users)
      .where(
        and(
          eq(users.id, teacherId),
          eq(users.role, 'TEACHER'),
          isNull(users.deletedAt),
        ),
      )
      .limit(1);
    if (!teacher) throw new NotFoundException('Teacher not found');
    return teacher;
  }

  private async issueClaimToken(
    userId: string,
    createdByAdminId: string | null,
    revokePriorUnused: boolean,
  ): Promise<{ claimUrl: string; expiresAt: string }> {
    const rawToken = randomBytes(32).toString('hex');
    const tokenHash = createHash('sha256').update(rawToken, 'utf8').digest('hex');
    const expiresAt = new Date(Date.now() + CLAIM_TTL_MS);

    await db.transaction(async (tx) => {
      if (revokePriorUnused) {
        await tx
          .delete(teacherClaimTokens)
          .where(
            and(
              eq(teacherClaimTokens.userId, userId),
              isNull(teacherClaimTokens.usedAt),
            ),
          );
      }
      await tx.insert(teacherClaimTokens).values({
        userId,
        tokenHash,
        expiresAt,
        createdByAdminId,
      });
    });

    return {
      claimUrl: `${this.config.appUrl}/claim-account?token=${rawToken}`,
      expiresAt: expiresAt.toISOString(),
    };
  }

  async listTeachers(filters: {
    search?: string;
    limit?: string;
  }): Promise<AdminMcpTeachersResponse> {
    const rawLimit = Number(filters.limit);
    const limit =
      Number.isFinite(rawLimit) && rawLimit > 0
        ? Math.min(Math.floor(rawLimit), 200)
        : 50;
    const teachers = await this.adminService.listTeachers({
      search: filters.search,
      limit: String(limit),
    });
    return { teachers };
  }

  async getTeacherSummary(teacherId: string): Promise<AdminMcpTeacherSummaryResponse> {
    const teacher = await this.assertTeacher(teacherId);
    const [taughtGrades, subjectRow, courseRows] = await Promise.all([
      this.onboardingService.getTeacherGrades(teacherId),
      teacher.subjectCategoryId
        ? db
            .select()
            .from(categories)
            .where(eq(categories.id, teacher.subjectCategoryId))
            .limit(1)
            .then((r) => r[0] ?? null)
        : Promise.resolve(null),
      db
        .select()
        .from(courses)
        .where(and(eq(courses.teacherId, teacherId), isNull(courses.deletedAt)))
        .orderBy(asc(courses.createdAt)),
    ]);

    const courseIds = courseRows.map((c) => c.id);
    const courseTitleById = new Map(courseRows.map((c) => [c.id, c.title]));

    const groupRows = courseIds.length
      ? await db
          .select()
          .from(groups)
          .where(and(inArray(groups.courseId, courseIds), isNull(groups.deletedAt)))
          .orderBy(asc(groups.createdAt))
      : [];

    const groupIds = groupRows.map((g) => g.id);
    const groupCounts = groupIds.length
      ? await db
          .select({
            groupId: groupStudents.groupId,
            value: countDistinct(groupStudents.studentId),
          })
          .from(groupStudents)
          .innerJoin(users, eq(groupStudents.studentId, users.id))
          .where(
            and(
              inArray(groupStudents.groupId, groupIds),
              isNull(users.deletedAt),
            ),
          )
          .groupBy(groupStudents.groupId)
      : [];

    const countByGroup = new Map(
      groupCounts.map((r) => [r.groupId, Number(r.value)]),
    );

    const [totalRow] = groupIds.length
      ? await db
          .select({ value: countDistinct(groupStudents.studentId) })
          .from(groupStudents)
          .innerJoin(users, eq(groupStudents.studentId, users.id))
          .where(
            and(
              inArray(groupStudents.groupId, groupIds),
              isNull(users.deletedAt),
            ),
          )
      : [{ value: 0 }];

    return {
      profile: serializeUser(teacher, taughtGrades),
      subject: subjectRow
        ? {
            id: subjectRow.id,
            name: subjectRow.name,
            nameAr: subjectRow.nameAr || subjectRow.name,
            nameEn: subjectRow.nameEn || subjectRow.name,
          }
        : null,
      published: teacher.landingPublished,
      publicUrl: teacher.landingSlug
        ? `${this.config.appUrl}/t/${teacher.landingSlug}`
        : null,
      courses: courseRows.map(serializeCourse),
      groups: groupRows.map((g) => ({
        id: g.id,
        courseId: g.courseId,
        courseTitle: courseTitleById.get(g.courseId) ?? '',
        name: g.name,
        joinCode: g.joinCode,
        days: g.days,
        time: g.time,
        isActive: g.isActive,
        requiresEntryCode: g.requiresEntryCode,
        unlockAllByDefault: g.unlockAllByDefault,
        studentCount: countByGroup.get(g.id) ?? 0,
        createdAt: g.createdAt.toISOString(),
      })),
      studentCount: Number(totalRow?.value ?? 0),
    };
  }

  async createTeacherAndProfile(
    dto: AdminMcpCreateTeacherDto,
    actorAdminId: string | null,
  ): Promise<AdminMcpCreateTeacherResponse> {
    const slug = dto.slug?.trim().toLowerCase() || undefined;
    if (slug) {
      const [existingSlug] = await db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.landingSlug, slug), isNull(users.deletedAt)))
        .limit(1);
      if (existingSlug) {
        throw new ConflictException('Landing link already taken');
      }
    }

    const avail = await this.onboardingService.checkAvailability({
      email: dto.email,
      phoneNumber: dto.phoneNumber,
      country: dto.country,
    });
    if (!avail.available) {
      throw new ConflictException(avail.reason ?? 'Email or phone already registered');
    }

    const generatedPassword =
      dto.password ?? randomBytes(24).toString('base64url');
    const created = await this.onboardingService.createTeacher({
      name: dto.name,
      email: dto.email,
      password: generatedPassword,
      phoneNumber: dto.phoneNumber,
      country: dto.country,
      courseFocus: dto.courseFocus,
      gradeIds: dto.gradeIds,
      customGrades: dto.customGrades,
      subject: dto.subject,
    });

    const patch: Partial<typeof users.$inferInsert> = {
      mustChangePassword: true,
      onboardingCompletedAt: new Date(),
      updatedAt: new Date(),
    };
    if (slug) patch.landingSlug = slug;
    if (dto.bio !== undefined) patch.landingBio = dto.bio.trim() || null;
    if (dto.landingPublished !== undefined) {
      if (dto.landingPublished && !slug) {
        throw new BadRequestException('Teacher must have a slug before publishing');
      }
      patch.landingPublished = dto.landingPublished;
    }

    const [updated] = await db
      .update(users)
      .set(patch)
      .where(eq(users.id, created.id))
      .returning()
      .catch((e) => {
        if (e?.code === '23505') {
          throw new ConflictException('Landing link already taken');
        }
        throw e;
      });

    const taughtGrades = await this.onboardingService.getTeacherGrades(updated.id);
    await invalidatePublicTeacherCaches(this.redis, updated.landingSlug);
    const { claimUrl, expiresAt } = await this.issueClaimToken(
      updated.id,
      actorAdminId,
      false,
    );

    return {
      teacher: serializeUser(updated, taughtGrades),
      claimUrl,
      expiresAt,
    };
  }

  async generateTeacherLoginLink(
    teacherId: string,
    actorAdminId: string | null,
  ): Promise<AdminMcpLoginLinkResponse> {
    const teacher = await this.assertTeacher(teacherId);
    if (!teacher.isActive) {
      throw new BadRequestException('Teacher account is suspended');
    }

    const { claimUrl, expiresAt } = await this.issueClaimToken(
      teacher.id,
      actorAdminId,
      true,
    );

    return {
      teacherId: teacher.id,
      claimUrl,
      expiresAt,
    };
  }

  async publishTeacherPage(
    teacherId: string,
    dto: AdminMcpPublishTeacherDto,
  ): Promise<AdminMcpPublishTeacherResponse> {
    const teacher = await this.assertTeacher(teacherId);
    const nextSlug =
      dto.slug !== undefined ? dto.slug.trim().toLowerCase() : undefined;

    if (nextSlug) {
      const [taken] = await db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.landingSlug, nextSlug), ne(users.id, teacherId), isNull(users.deletedAt)))
        .limit(1);
      if (taken) {
        throw new ConflictException('Landing link already taken');
      }
    }

    const effectiveSlug = nextSlug ?? teacher.landingSlug;
    if (dto.published && !effectiveSlug) {
      throw new BadRequestException('Teacher must have a slug before publishing');
    }

    const patch: Partial<typeof users.$inferInsert> = {
      landingPublished: dto.published,
      updatedAt: new Date(),
    };
    if (nextSlug !== undefined) patch.landingSlug = nextSlug;
    if (dto.bio !== undefined) patch.landingBio = dto.bio.trim() || null;

    const [updated] = await db
      .update(users)
      .set(patch)
      .where(eq(users.id, teacherId))
      .returning()
      .catch((e) => {
        if (e?.code === '23505') {
          throw new ConflictException('Landing link already taken');
        }
        throw e;
      });

    const taughtGrades = await this.onboardingService.getTeacherGrades(teacherId);
    await invalidatePublicTeacherCaches(this.redis, teacher.landingSlug, updated.landingSlug);
    return {
      teacher: serializeUser(updated, taughtGrades),
      publicUrl: updated.landingSlug
        ? `${this.config.appUrl}/t/${updated.landingSlug}`
        : null,
    };
  }

  private async ensureGradeTx(
    name: string,
    country: Country,
    tx: Pick<typeof db, 'select' | 'insert'>,
  ): Promise<{ id: string }> {
    const trimmed = name.trim();
    const [existing] = await tx
      .select({ id: grades.id })
      .from(grades)
      .where(
        and(
          eq(grades.country, country),
          or(
            ilike(grades.name, trimmed),
            ilike(grades.nameAr, trimmed),
            ilike(grades.nameEn, trimmed),
          ),
        ),
      )
      .limit(1);
    if (existing) return existing;
    const [created] = await tx
      .insert(grades)
      .values({ country, name: trimmed, nameAr: trimmed, nameEn: trimmed })
      .returning({ id: grades.id });
    await this.redis?.del(...CACHE_KEYS.allGradeKeys);
    return created;
  }

  private async ensureCategoryTx(
    name: string,
    tx: Pick<typeof db, 'select' | 'insert'>,
  ): Promise<{ id: string }> {
    const trimmed = name.trim();
    const [existing] = await tx
      .select({ id: categories.id })
      .from(categories)
      .where(
        or(
          ilike(categories.name, trimmed),
          ilike(categories.nameAr, trimmed),
          ilike(categories.nameEn, trimmed),
        ),
      )
      .limit(1);
    if (existing) return existing;
    const [created] = await tx
      .insert(categories)
      .values({ name: trimmed, nameAr: trimmed, nameEn: trimmed })
      .returning({ id: categories.id });
    await this.redis?.del(CACHE_KEYS.categories);
    return created;
  }

  async createCourseAndLessons(
    teacherId: string,
    dto: AdminMcpCreateCourseDto,
  ): Promise<AdminMcpCreateCourseResponse> {
    const teacher = await this.assertTeacher(teacherId);
    const courseType = dto.courseType ?? 'ACADEMIC';

    const result = await db.transaction(async (tx) => {
      let gradeId = dto.gradeId ?? null;
      let categoryId = dto.categoryId ?? null;

      if (courseType === 'ACADEMIC') {
        if (gradeId) {
          const [grade] = await tx
            .select({ id: grades.id })
            .from(grades)
            .where(eq(grades.id, gradeId))
            .limit(1);
          if (!grade) throw new NotFoundException('Grade not found');
        } else if (dto.gradeName?.trim()) {
          gradeId = (await this.ensureGradeTx(dto.gradeName, teacher.country, tx)).id;
        } else {
          throw new BadRequestException('Academic courses require gradeId or gradeName');
        }
      } else {
        if (categoryId) {
          const [cat] = await tx
            .select({ id: categories.id })
            .from(categories)
            .where(eq(categories.id, categoryId))
            .limit(1);
          if (!cat) throw new NotFoundException('Category not found');
        } else if (dto.categoryName?.trim()) {
          categoryId = (await this.ensureCategoryTx(dto.categoryName, tx)).id;
        }
      }

      const [course] = await tx
        .insert(courses)
        .values({
          title: dto.title,
          description: dto.description?.trim() || null,
          courseType,
          teacherId,
          gradeId,
          semester: dto.semester?.trim() || null,
          categoryId,
          previewUrl: dto.previewUrl?.trim() || null,
          isPublished: dto.isPublished ?? true,
        })
        .returning();

      const createdModules: AdminMcpCreateCourseResponse['modules'] = [];
      for (let mIdx = 0; mIdx < (dto.modules?.length ?? 0); mIdx++) {
        const modInput = dto.modules![mIdx];
        const [mod] = await tx
          .insert(modules)
          .values({
            courseId: course.id,
            title: modInput.title,
            displayOrder: mIdx,
          })
          .returning();

        const createdLessons = [];
        for (let lIdx = 0; lIdx < (modInput.lessons?.length ?? 0); lIdx++) {
          const lessonInput = modInput.lessons![lIdx];
          const [lesson] = await tx
            .insert(lessons)
            .values({
              moduleId: mod.id,
              title: lessonInput.title,
              content: lessonInput.content ?? null,
              displayOrder: lIdx,
            })
            .returning();
          createdLessons.push(serializeLesson(lesson));
        }

        createdModules.push({
          ...serializeModule(mod),
          lessons: createdLessons,
        });
      }

      return {
        course: serializeCourse(course),
        modules: createdModules,
      };
    });

    await invalidatePublicTeacherCaches(this.redis, teacher.landingSlug);
    await this.usage.track({
      userId: teacherId,
      role: 'TEACHER',
      event: 'teacher.course_created',
      entityId: result.course.id,
      metadata: { courseType: result.course.courseType, source: 'admin_mcp' },
    });

    return result;
  }

  async createGroup(
    teacherId: string,
    dto: AdminMcpCreateGroupDto,
  ): Promise<AdminMcpCreateGroupResponse> {
    await this.assertTeacher(teacherId);

    const [course] = await db
      .select()
      .from(courses)
      .where(and(eq(courses.id, dto.courseId), isNull(courses.deletedAt)))
      .limit(1);
    if (!course) throw new NotFoundException('Course not found');
    if (course.teacherId !== teacherId) {
      throw new ForbiddenException('Course does not belong to this teacher');
    }

    let joinCode = genJoinCode();
    for (let i = 0; i < 5; i++) {
      const [dupe] = await db
        .select({ id: groups.id })
        .from(groups)
        .where(eq(groups.joinCode, joinCode))
        .limit(1);
      if (!dupe) break;
      joinCode = genJoinCode();
    }

    const [group] = await db
      .insert(groups)
      .values({
        courseId: course.id,
        name: dto.name.trim(),
        joinCode,
        days: dto.days?.trim() || null,
        time: dto.time?.trim() || null,
        whatsappMessage: dto.whatsappMessage?.trim() || null,
        requiresEntryCode: dto.requiresEntryCode ?? true,
        unlockAllByDefault: dto.unlockAllByDefault ?? true,
      })
      .returning();

    await this.entitlementsService.invalidateCache(teacherId);
    await this.usage.track({
      userId: teacherId,
      role: 'TEACHER',
      event: 'teacher.group_created',
      entityId: group.id,
      metadata: { courseId: course.id, source: 'admin_mcp' },
    });

    const joinUrl = `${this.config.appUrl}/join/${group.joinCode}`;
    const inviteText = group.whatsappMessage
      ? `${group.whatsappMessage}\n${joinUrl}`
      : `انضم إلى مجموعة «${group.name}» في امتياز\nرمز الانضمام: ${group.joinCode}\n${joinUrl}`;
    const whatsappInviteUrl = `https://wa.me/?text=${encodeURIComponent(inviteText)}`;

    return {
      group: serializeGroup(group),
      joinCode: group.joinCode,
      joinUrl,
      whatsappInviteUrl,
    };
  }

  async createQuizImageUpload(
    teacherId: string,
    dto: AdminMcpQuizImageUploadDto,
  ): Promise<AdminMcpQuizImageUploadResponse> {
    await this.assertTeacher(teacherId);
    const [course] = await db
      .select({ id: courses.id, teacherId: courses.teacherId })
      .from(courses)
      .where(and(eq(courses.id, dto.courseId), isNull(courses.deletedAt)))
      .limit(1);
    if (!course) throw new NotFoundException('Course not found');
    if (course.teacherId !== teacherId) {
      throw new ForbiddenException('Course does not belong to this teacher');
    }

    const objectKey = StorageService.buildQuizImageKey(dto.courseId, dto.fileName);
    const uploadUrl = await this.storage.presignedPut(objectKey, {
      contentType: dto.mimeType,
      contentLength: dto.fileSizeBytes,
      maxSizeBytes: MAX_QUIZ_IMAGE_BYTES,
      allowedMimeTypes: ALLOWED_IMAGE_MIME_TYPES,
    });
    return { objectKey, uploadUrl };
  }

  async createExamWithQuestions(
    teacherId: string,
    dto: AdminMcpCreateExamDto,
  ): Promise<AdminMcpCreateExamResponse> {
    await this.assertTeacher(teacherId);

    let courseId: string;
    let courseMeta: { gradeId: string | null; categoryId: string | null };
    let target: { courseId?: string; moduleId?: string; lessonId?: string };

    if (dto.targetType === 'course') {
      const [course] = await db
        .select()
        .from(courses)
        .where(and(eq(courses.id, dto.targetId), isNull(courses.deletedAt)))
        .limit(1);
      if (!course) throw new NotFoundException('Course not found');
      if (course.teacherId !== teacherId) {
        throw new ForbiddenException('Course does not belong to this teacher');
      }
      courseId = course.id;
      courseMeta = { gradeId: course.gradeId, categoryId: course.categoryId };
      target = { courseId };
    } else if (dto.targetType === 'module') {
      const [row] = await db
        .select({ mod: modules, course: courses })
        .from(modules)
        .innerJoin(courses, eq(modules.courseId, courses.id))
        .where(and(eq(modules.id, dto.targetId), isNull(courses.deletedAt)))
        .limit(1);
      if (!row) throw new NotFoundException('Module not found');
      if (row.course.teacherId !== teacherId) {
        throw new ForbiddenException('Module does not belong to this teacher');
      }
      courseId = row.course.id;
      courseMeta = { gradeId: row.course.gradeId, categoryId: row.course.categoryId };
      target = { moduleId: row.mod.id };
    } else {
      const [row] = await db
        .select({ lesson: lessons, course: courses })
        .from(lessons)
        .innerJoin(modules, eq(lessons.moduleId, modules.id))
        .innerJoin(courses, eq(modules.courseId, courses.id))
        .where(and(eq(lessons.id, dto.targetId), isNull(courses.deletedAt)))
        .limit(1);
      if (!row) throw new NotFoundException('Lesson not found');
      if (row.course.teacherId !== teacherId) {
        throw new ForbiddenException('Lesson does not belong to this teacher');
      }
      courseId = row.course.id;
      courseMeta = { gradeId: row.course.gradeId, categoryId: row.course.categoryId };
      target = { lessonId: row.lesson.id };
    }

    for (const q of dto.questions) {
      if (q.imageKey && !q.imageKey.startsWith(`courses/${courseId}/quiz/`)) {
        throw new ForbiddenException('Question image does not belong to this course');
      }
      if (q.questionType === 'MCQ' && q.options && !q.options.includes(q.correctAnswer)) {
        throw new BadRequestException('MCQ correctAnswer must be one of options');
      }
      if (
        q.questionType === 'TRUE_FALSE' &&
        !['true', 'false'].includes(q.correctAnswer.toLowerCase())
      ) {
        throw new BadRequestException('TRUE_FALSE correctAnswer must be true/false');
      }
    }

    const { quiz, insertedQuestions } = await db.transaction(async (tx) => {
      let displayOrder = 0;
      if (target.lessonId) {
        const rows = await tx
          .select({ displayOrder: quizzes.displayOrder })
          .from(quizzes)
          .where(eq(quizzes.lessonId, target.lessonId));
        displayOrder = Math.max(-1, ...rows.map((r) => r.displayOrder)) + 1;
      } else if (target.moduleId) {
        const [quizRows, lessonRows] = await Promise.all([
          tx
            .select({ displayOrder: quizzes.displayOrder })
            .from(quizzes)
            .where(eq(quizzes.moduleId, target.moduleId)),
          tx
            .select({ displayOrder: lessons.displayOrder })
            .from(lessons)
            .where(and(eq(lessons.moduleId, target.moduleId), isNull(lessons.groupId))),
        ]);
        displayOrder =
          Math.max(
            -1,
            ...quizRows.map((r) => r.displayOrder),
            ...lessonRows.map((r) => r.displayOrder),
          ) + 1;
      } else if (target.courseId) {
        const rows = await tx
          .select({ displayOrder: quizzes.displayOrder })
          .from(quizzes)
          .where(eq(quizzes.courseId, target.courseId));
        displayOrder = Math.max(-1, ...rows.map((r) => r.displayOrder)) + 1;
      }

      const bankIdsByIndex = new Map<number, string>();
      if (dto.saveToBank === true) {
        let subjectName: string | null = null;
        if (courseMeta.categoryId) {
          const [category] = await tx
            .select({
              name: categories.name,
              nameAr: categories.nameAr,
              nameEn: categories.nameEn,
            })
            .from(categories)
            .where(eq(categories.id, courseMeta.categoryId))
            .limit(1);
          subjectName = category?.name || category?.nameAr || category?.nameEn || null;
        }

        const existingItems = await tx
          .select({
            id: questionBankItems.id,
            questionType: questionBankItems.questionType,
            prompt: questionBankItems.prompt,
            correctAnswer: questionBankItems.correctAnswer,
          })
          .from(questionBankItems)
          .where(eq(questionBankItems.teacherId, teacherId));

        const existingByKey = new Map<string, string>();
        for (const item of existingItems) {
          const key = `${item.questionType}\0${item.prompt.trim().toLowerCase()}\0${item.correctAnswer.trim().toLowerCase()}`;
          if (!existingByKey.has(key)) {
            existingByKey.set(key, item.id);
          }
        }

        for (let i = 0; i < dto.questions.length; i++) {
          const q = dto.questions[i];
          const normalizedAnswer =
            q.questionType === 'TRUE_FALSE' ? q.correctAnswer.toLowerCase() : q.correctAnswer;
          const key = `${q.questionType}\0${q.prompt.trim().toLowerCase()}\0${normalizedAnswer.trim().toLowerCase()}`;
          const matchedId = existingByKey.get(key);
          if (matchedId) {
            bankIdsByIndex.set(i, matchedId);
            continue;
          }
          const [createdBank] = await tx
            .insert(questionBankItems)
            .values({
              teacherId,
              subject: subjectName,
              gradeId: courseMeta.gradeId,
              difficulty: 'medium',
              tags: [],
              questionType: q.questionType as QuestionType,
              prompt: q.prompt,
              imageKey: q.imageKey ?? null,
              options: q.questionType === 'MCQ' ? (q.options ?? null) : null,
              correctAnswer: normalizedAnswer,
              explanation: q.explanation ?? null,
              points: q.points ?? (q.questionType === 'WRITTEN' ? 10 : 1),
            })
            .returning({ id: questionBankItems.id });
          existingByKey.set(key, createdBank.id);
          bankIdsByIndex.set(i, createdBank.id);
        }
      }

      const [createdQuiz] = await tx
        .insert(quizzes)
        .values({ ...target, title: dto.title, displayOrder })
        .returning();

      const inserted = dto.questions.length
        ? await tx
            .insert(quizQuestions)
            .values(
              dto.questions.map((q, i) => ({
                quizId: createdQuiz.id,
                bankItemId: bankIdsByIndex.get(i) ?? null,
                questionType: q.questionType as QuestionType,
                prompt: q.prompt,
                imageKey: q.imageKey ?? null,
                options: q.options ?? null,
                correctAnswer:
                  q.questionType === 'TRUE_FALSE'
                    ? q.correctAnswer.toLowerCase()
                    : q.correctAnswer,
                explanation: q.explanation ?? null,
                points: q.points ?? (q.questionType === 'WRITTEN' ? 10 : 1),
                displayOrder: q.displayOrder ?? i,
              })),
            )
            .returning()
        : [];

      return { quiz: createdQuiz, insertedQuestions: inserted };
    });

    const imageUrls = new Map<string, string | null>();
    for (const key of new Set(
      insertedQuestions.map((q) => q.imageKey).filter((k): k is string => !!k),
    )) {
      try {
        imageUrls.set(key, await this.storage.presignedGet(key));
      } catch {
        imageUrls.set(key, null);
      }
    }

    await this.usage.track({
      userId: teacherId,
      role: 'TEACHER',
      event: 'teacher.quiz_created',
      entityId: quiz.id,
      metadata: { courseId, source: 'admin_mcp', saveToBank: dto.saveToBank === true },
    });

    return {
      ...serializeQuiz(quiz),
      questions: insertedQuestions.map((q) =>
        serializeTeacherQuizQuestion(q, q.imageKey ? (imageUrls.get(q.imageKey) ?? null) : null),
      ),
    };
  }

  async enrollStudentInGroup(
    groupId: string,
    dto: AdminMcpEnrollStudentDto,
  ): Promise<AdminMcpEnrollStudentResponse> {
    const [groupRow] = await db
      .select({
        group: groups,
        course: courses,
        teacher: {
          id: users.id,
          isActive: users.isActive,
          deletedAt: users.deletedAt,
        },
      })
      .from(groups)
      .innerJoin(courses, eq(groups.courseId, courses.id))
      .innerJoin(users, eq(courses.teacherId, users.id))
      .where(
        and(
          eq(groups.id, groupId),
          isNull(groups.deletedAt),
          isNull(courses.deletedAt),
        ),
      )
      .limit(1);

    if (!groupRow) throw new NotFoundException('Group not found');
    if (groupRow.teacher.deletedAt !== null || !groupRow.teacher.isActive) {
      throw new BadRequestException('Teacher account is inactive or deleted');
    }
    if (!groupRow.group.isActive) {
      throw new BadRequestException('Group is inactive');
    }

    let student: typeof users.$inferSelect | undefined;
    let created = false;

    if (dto.studentId) {
      const [found] = await db
        .select()
        .from(users)
        .where(
          and(
            eq(users.id, dto.studentId),
            eq(users.role, 'STUDENT'),
            isNull(users.deletedAt),
          ),
        )
        .limit(1);
      if (!found) throw new NotFoundException('Student not found');
      student = found;
    } else if (dto.phoneNumber) {
      const syntheticEmail = buildSyntheticEmail(dto.phoneNumber);
      const emailLookup = dto.email?.trim().toLowerCase();
      const [existing] = await db
        .select()
        .from(users)
        .where(
          or(
            eq(users.phoneNumber, dto.phoneNumber),
            eq(users.email, syntheticEmail),
            ...(emailLookup ? [eq(users.email, emailLookup)] : []),
          ),
        )
        .limit(1);

      if (existing) {
        if (existing.role !== 'STUDENT' || existing.deletedAt) {
          throw new BadRequestException(
            'Phone number or email is registered to a non-student or deactivated account',
          );
        }
        student = existing;
      } else {
        if (!dto.name?.trim()) {
          throw new BadRequestException(
            'name is required when creating a new student',
          );
        }
        const country = dto.country ?? 'OM';
        const email = emailLookup ?? syntheticEmail;
        const monitoringCode = await generateUniqueMonitoringCode();
        const signup = await auth.api.signUpEmail({
          body: {
            name: dto.name.trim(),
            email,
            password: dto.phoneNumber.replace(/[^\d]/g, ''),
            role: 'STUDENT',
            country,
            phoneNumber: dto.phoneNumber,
            gradeId: dto.gradeId,
            monitoringCode,
          },
          returnHeaders: true,
        });
        await db
          .update(users)
          .set({ mustChangePassword: true, monitoringCode })
          .where(eq(users.id, signup.response.user.id));
        const [fresh] = await db
          .select()
          .from(users)
          .where(eq(users.id, signup.response.user.id))
          .limit(1);
        student = fresh;
        created = true;
        await this.usage.track({
          userId: student.id,
          role: 'STUDENT',
          event: 'user.signup',
          metadata: { country, source: 'admin_mcp' },
        });
      }
    }

    if (!student) {
      throw new BadRequestException('studentId or phoneNumber is required');
    }

    const [already] = await db
      .select({ id: groupStudents.id })
      .from(groupStudents)
      .where(
        and(
          eq(groupStudents.groupId, groupId),
          eq(groupStudents.studentId, student.id),
        ),
      )
      .limit(1);

    await this.adminService.adminEnroll(student.id, groupId);

    return {
      ok: true,
      groupId,
      student: serializeUser(student),
      created,
      enrolled: !already,
    };
  }
}

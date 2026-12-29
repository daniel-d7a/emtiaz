import {
  BadRequestException,
  ForbiddenException,
  forwardRef,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { and, asc, count, countDistinct, eq, ilike, inArray, isNotNull, isNull, or } from 'drizzle-orm';
import { db } from '../../db';
import { StorageService } from '../storage/storage.service';
import { TeacherEntitlementsService } from './teacher-entitlements.service';
import { AdminService } from '../admin/admin.service';
import { UsageService } from '../analytics/usage.service';
import { RedisService } from '../redis/redis.service';
import { CACHE_KEYS, CACHE_TTL_SEC, invalidatePublicTeacherCaches } from '../redis/cache-keys';
import type {
  GradeItem,
  TeacherCourse,
  TeacherCurriculum,
  TeacherStats,
} from '../../../shared/api';
import { gradeCountryFor, isCountryCode, type Country } from '../../../shared/countries';
import {
  serializeAttachment,
  serializeCourse,
  serializeGrade,
  serializeGroup,
  serializeLesson,
  serializeModule,
  serializeQuiz,
  serializeTeacherQuizQuestion,
} from '../../lib/serializers';
import {
  categories,
  courses,
  grades,
  groupLessonAccess,
  groupStudents,
  groups,
  lessonAttachments,
  lessonCompletions,
  lessons,
  modules,
  quizQuestions,
  quizzes,
  users,
} from '../../db/schema';
import { assertCourseAccess, type TeacherActor } from './teacher-access';

/** Manages teacher dashboard stats, courses, modules, lessons, and curriculum assembly. */
@Injectable()
export class TeacherCoursesService {
  constructor(
    private readonly storage: StorageService,
    private readonly entitlementsService: TeacherEntitlementsService,
    @Inject(forwardRef(() => AdminService))
    private readonly admin: AdminService,
    private readonly usage: UsageService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  async homeStats(teacherId: string): Promise<TeacherStats> {
    const [courseRow] = await db
      .select({ value: count() })
      .from(courses)
      .where(and(eq(courses.teacherId, teacherId), isNull(courses.deletedAt)));
    const [groupRow] = await db
      .select({ value: count() })
      .from(groups)
      .innerJoin(courses, eq(groups.courseId, courses.id))
      .where(
        and(
          eq(courses.teacherId, teacherId),
          isNull(courses.deletedAt),
          isNull(groups.deletedAt),
        ),
      );
    const [studentRow] = await db
      .select({ value: countDistinct(groupStudents.studentId) })
      .from(groupStudents)
      .innerJoin(groups, eq(groupStudents.groupId, groups.id))
      .innerJoin(courses, eq(groups.courseId, courses.id))
      .innerJoin(users, eq(groupStudents.studentId, users.id))
      .where(
        and(
          eq(courses.teacherId, teacherId),
          isNull(courses.deletedAt),
          isNull(groups.deletedAt),
          isNull(users.deletedAt),
        ),
      );
    return {
      curricula: Number(courseRow?.value ?? 0),
      groups: Number(groupRow?.value ?? 0),
      uniqueStudents: Number(studentRow?.value ?? 0),
    };
  }

  private async signedImage(key: string | null): Promise<string | null> {
    if (!key) return null;
    try {
      return await this.storage.presignedGet(key);
    } catch {
      return null;
    }
  }

  async listCourses(teacherId: string): Promise<TeacherCourse[]> {
    const coursesList = await db
      .select()
      .from(courses)
      .where(and(eq(courses.teacherId, teacherId), isNull(courses.deletedAt)))
      .orderBy(asc(courses.createdAt));
    const courseIds = coursesList.map((c) => c.id);
    const groupsList = courseIds.length
      ? await db
          .select()
          .from(groups)
          .where(and(inArray(groups.courseId, courseIds), isNull(groups.deletedAt)))
      : [];
    const groupIds = groupsList.map((g) => g.id);
    const memberships = groupIds.length
      ? await db
          .select({ groupId: groupStudents.groupId, studentId: groupStudents.studentId })
          .from(groupStudents)
          .innerJoin(users, eq(groupStudents.studentId, users.id))
          .where(and(inArray(groupStudents.groupId, groupIds), isNull(users.deletedAt)))
      : [];
    const lessonRows = courseIds.length
      ? await db
          .select({
            id: lessons.id,
            title: lessons.title,
            createdAt: lessons.createdAt,
            courseId: modules.courseId,
            groupId: lessons.groupId,
          })
          .from(lessons)
          .innerJoin(modules, eq(lessons.moduleId, modules.id))
          .where(inArray(modules.courseId, courseIds))
      : [];
    const studentIds = [...new Set(memberships.map((m) => m.studentId))];
    const lessonIds = lessonRows.map((l) => l.id);
    const hiddenLessonAccess =
      groupIds.length && lessonIds.length
        ? await db
            .select({
              groupId: groupLessonAccess.groupId,
              lessonId: groupLessonAccess.lessonId,
            })
            .from(groupLessonAccess)
            .where(
              and(
                inArray(groupLessonAccess.groupId, groupIds),
                eq(groupLessonAccess.isHidden, true),
                inArray(groupLessonAccess.lessonId, lessonIds),
              ),
            )
        : [];
    const hiddenLessonSet = new Set(
      hiddenLessonAccess.map((r) => `${r.groupId}:${r.lessonId}`),
    );
    const completions =
      lessonIds.length && studentIds.length
        ? await db
            .select({
              studentId: lessonCompletions.studentId,
              lessonId: lessonCompletions.lessonId,
            })
            .from(lessonCompletions)
            .where(
              and(
                inArray(lessonCompletions.lessonId, lessonIds),
                inArray(lessonCompletions.studentId, studentIds),
              ),
            )
        : [];
    const imageUrls = new Map(
      await Promise.all(
        coursesList
          .filter((c) => c.image)
          .map(async (c) => [c.id, await this.signedImage(c.image)] as const),
      ),
    );
    return coursesList.map((c) => {
      const cGroups = groupsList.filter((g) => g.courseId === c.id);
      const cGroupIds = new Set(cGroups.map((g) => g.id));
      const cStudentIds = new Set(
        memberships.filter((m) => cGroupIds.has(m.groupId)).map((m) => m.studentId),
      );
      const allCourseLessons = lessonRows.filter((l) => l.courseId === c.id);
      const masterCourseLessons = allCourseLessons.filter((l) => l.groupId === null);
      const cLessonIds = new Set(masterCourseLessons.map((l) => l.id));
      const done = completions.filter(
        (x) => cStudentIds.has(x.studentId) && cLessonIds.has(x.lessonId),
      ).length;
      const possible = cStudentIds.size * cLessonIds.size;
      const latest = [...masterCourseLessons].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      )[0];
      return {
        ...serializeCourse(c),
        imageUrl: imageUrls.get(c.id) ?? null,
        analytics: {
          students: cStudentIds.size,
          groups: cGroups.length,
          lessons: cLessonIds.size,
          avgProgress: possible ? Math.round((done / possible) * 100) : 0,
        },
        latestLesson: latest ? { id: latest.id, title: latest.title } : null,
        groups: cGroups.map((g) => {
          const members = memberships.filter((m) => m.groupId === g.id);
          const memberIds = new Set(members.map((m) => m.studentId));
          const visibleCourseLessons = allCourseLessons.filter(
            (l) =>
              (l.groupId === null || l.groupId === g.id) &&
              !hiddenLessonSet.has(`${g.id}:${l.id}`),
          );
          const visibleLessonIds = new Set(visibleCourseLessons.map((l) => l.id));
          const groupDone = completions.filter(
            (x) => memberIds.has(x.studentId) && visibleLessonIds.has(x.lessonId),
          ).length;
          const groupPossible = memberIds.size * visibleLessonIds.size;
          return {
            ...serializeGroup(g),
            studentCount: members.length,
            progress: groupPossible ? Math.round((groupDone / groupPossible) * 100) : 0,
          };
        }),
      };
    });
  }

  async listGrades(teacherId: string, country?: string): Promise<GradeItem[]> {
    let targetCountry: Country;
    if (isCountryCode(country)) {
      targetCountry = country;
    } else {
      const [teacher] = await db
        .select({ country: users.country })
        .from(users)
        .where(eq(users.id, teacherId))
        .limit(1);
      targetCountry = (teacher?.country as Country) ?? 'OM';
    }
    const gradeCountry = gradeCountryFor(targetCountry);
    const cacheKey = CACHE_KEYS.grades(gradeCountry);
    const cached = await this.redis?.getJson<GradeItem[]>(cacheKey);
    if (cached) return cached;
    const rows = await db
      .select()
      .from(grades)
      .where(eq(grades.country, gradeCountry))
      .orderBy(asc(grades.displayOrder), asc(grades.nameEn));
    const serialized = rows.map(serializeGrade);
    await this.redis?.setJson(cacheKey, serialized, CACHE_TTL_SEC.taxonomy);
    return serialized;
  }

  async createCourse(
    teacherId: string,
    dto: {
      title: string;
      description?: string;
      courseType: 'ACADEMIC' | 'GENERAL';
      gradeId?: string;
      gradeName?: string;
      semester?: string;
      categoryId?: string;
      categoryName?: string;
      previewUrl?: string | null;
    },
  ) {
    let gradeId = dto.gradeId;
    let categoryId = dto.categoryId;
    if (dto.courseType === 'ACADEMIC') {
      if (!gradeId && dto.gradeName?.trim()) {
        const [teacher] = await db
          .select({ country: users.country })
          .from(users)
          .where(eq(users.id, teacherId))
          .limit(1);
        gradeId = (await this.ensureGrade(dto.gradeName, gradeCountryFor(teacher?.country))).id;
      }
      if (!gradeId) throw new ForbiddenException('Academic courses need a grade');
    } else if (!categoryId && dto.categoryName?.trim()) {
      categoryId = (await this.ensureCategory(dto.categoryName)).id;
    }
    const [course] = await db
      .insert(courses)
      .values({
        title: dto.title,
        description: dto.description,
        courseType: dto.courseType,
        teacherId,
        gradeId,
        semester: dto.semester?.trim() || null,
        categoryId,
        previewUrl: dto.previewUrl?.trim() || null,
      })
      .returning();
    await invalidatePublicTeacherCaches(this.redis);
    await this.usage.track({
      userId: teacherId,
      role: 'TEACHER',
      event: 'teacher.course_created',
      entityId: course.id,
      metadata: { courseType: course.courseType },
    });
    return serializeCourse(course);
  }

  private async ensureGrade(name: string, country: Country = 'OM'): Promise<{ id: string }> {
    const trimmed = name.trim();
    const [existing] = await db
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
    const [created] = await db
      .insert(grades)
      .values({
        country,
        name: trimmed,
        nameAr: trimmed,
        nameEn: trimmed,
      })
      .returning({ id: grades.id });
    await this.redis?.del(...CACHE_KEYS.allGradeKeys);
    return created;
  }

  private async ensureCategory(name: string): Promise<{ id: string }> {
    const trimmed = name.trim();
    const [existing] = await db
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
    const [created] = await db
      .insert(categories)
      .values({
        name: trimmed,
        nameAr: trimmed,
        nameEn: trimmed,
      })
      .returning({ id: categories.id });
    await this.redis?.del(CACHE_KEYS.categories);
    return created;
  }

  async updateCourse(
    user: TeacherActor,
    courseId: string,
    dto: Partial<{
      title: string;
      description: string;
      isPublished: boolean;
      gradeId: string;
      semester: string;
      categoryId: string;
      image: string | null;
      previewUrl: string | null;
    }>,
  ) {
    const before = await assertCourseAccess(user, courseId);
    const patch = { ...dto };
    if (patch.image !== undefined) {
      const image = patch.image?.trim() || null;
      if (image && !image.startsWith(`courses/${courseId}/cover/`)) {
        throw new BadRequestException('image must be an uploaded course cover');
      }
      patch.image = image;
    }
    if (patch.previewUrl !== undefined) patch.previewUrl = patch.previewUrl?.trim() || null;
    const [updated] = await db
      .update(courses)
      .set(patch)
      .where(eq(courses.id, courseId))
      .returning();
    if (before.image && before.image !== updated.image) {
      await this.storage.deleteObject(before.image);
    }
    await invalidatePublicTeacherCaches(this.redis);
    return serializeCourse(updated);
  }

  async addModule(user: TeacherActor, courseId: string, title: string) {
    await assertCourseAccess(user, courseId);
    const existing = await db.select().from(modules).where(eq(modules.courseId, courseId));
    const [mod] = await db
      .insert(modules)
      .values({ courseId, title, displayOrder: existing.length })
      .returning();
    return serializeModule(mod);
  }

  async reorderModules(user: TeacherActor, courseId: string, moduleIds: string[]) {
    await assertCourseAccess(user, courseId);
    await Promise.all(
      moduleIds.map((id, i) =>
        db
          .update(modules)
          .set({ displayOrder: i })
          .where(and(eq(modules.id, id), eq(modules.courseId, courseId))),
      ),
    );
    return this.getCourseCurriculum(courseId);
  }

  async updateModule(user: TeacherActor, moduleId: string, dto: { title: string }) {
    const [mod] = await db.select().from(modules).where(eq(modules.id, moduleId));
    if (!mod) throw new NotFoundException('Module not found');
    await assertCourseAccess(user, mod.courseId);
    const [updated] = await db
      .update(modules)
      .set(dto)
      .where(eq(modules.id, moduleId))
      .returning();
    return serializeModule(updated);
  }

  async addLesson(
    user: TeacherActor,
    moduleId: string,
    dto: { title: string; content?: string },
  ) {
    const [mod] = await db.select().from(modules).where(eq(modules.id, moduleId));
    if (!mod) throw new NotFoundException('Module not found');
    await assertCourseAccess(user, mod.courseId);
    const existing = await db
      .select()
      .from(lessons)
      .where(and(eq(lessons.moduleId, moduleId), isNull(lessons.groupId)));
    const [unitQuiz] = await db
      .select({ displayOrder: quizzes.displayOrder })
      .from(quizzes)
      .where(eq(quizzes.moduleId, moduleId));
    const [lesson] = await db
      .insert(lessons)
      .values({
        moduleId,
        title: dto.title,
        content: dto.content,
        displayOrder:
          Math.max(-1, ...existing.map((l) => l.displayOrder), unitQuiz?.displayOrder ?? -1) + 1,
      })
      .returning();
    await this.admin.audit(user.id, 'lesson.create', 'lesson', lesson.id, {
      moduleId,
      title: lesson.title,
    });
    return serializeLesson(lesson);
  }

  async updateLesson(
    user: TeacherActor,
    lessonId: string,
    dto: Partial<{ title: string; content: string }>,
  ) {
    const [lesson] = await db.select().from(lessons).where(eq(lessons.id, lessonId));
    if (!lesson) throw new NotFoundException('Lesson not found');
    const [mod] = await db.select().from(modules).where(eq(modules.id, lesson.moduleId));
    await assertCourseAccess(user, mod.courseId);
    if (lesson.groupId !== null) {
      throw new BadRequestException('Group extra lessons must be managed from the group pacing tab');
    }
    const [updated] = await db
      .update(lessons)
      .set(dto)
      .where(eq(lessons.id, lessonId))
      .returning();
    await this.admin.audit(user.id, 'lesson.update', 'lesson', lessonId, {
      moduleId: mod.id,
      title: updated.title,
    });
    return serializeLesson(updated);
  }

  async reorderModuleItems(
    user: TeacherActor,
    moduleId: string,
    items: Array<{ id: string; type: 'lesson' | 'quiz' }>,
  ) {
    const [mod] = await db.select().from(modules).where(eq(modules.id, moduleId));
    if (!mod) throw new NotFoundException('Module not found');
    await assertCourseAccess(user, mod.courseId);
    const lessonRows = await db
      .select({ id: lessons.id })
      .from(lessons)
      .where(and(eq(lessons.moduleId, moduleId), isNull(lessons.groupId)));
    const quizRows = await db
      .select({ id: quizzes.id })
      .from(quizzes)
      .where(eq(quizzes.moduleId, moduleId));
    const lessonIds = new Set(lessonRows.map((l) => l.id));
    const quizIds = new Set(quizRows.map((q) => q.id));
    const seen = new Set<string>();
    if (items.length !== lessonRows.length + quizRows.length) {
      throw new BadRequestException('Reorder list must include every lesson and unit quiz');
    }
    for (const item of items) {
      if (seen.has(item.id)) throw new BadRequestException('Duplicate item');
      seen.add(item.id);
      if (item.type === 'lesson' && !lessonIds.has(item.id)) {
        throw new BadRequestException('Lesson does not belong to this module');
      }
      if (item.type === 'quiz' && !quizIds.has(item.id)) {
        throw new BadRequestException('Quiz does not belong to this module');
      }
    }
    await Promise.all(
      items.map((item, i) =>
        item.type === 'lesson'
          ? db.update(lessons).set({ displayOrder: i }).where(eq(lessons.id, item.id))
          : db.update(quizzes).set({ displayOrder: i }).where(eq(quizzes.id, item.id)),
      ),
    );
    return this.getCourseCurriculum(mod.courseId);
  }

  async getCourseCurriculumFor(user: TeacherActor, courseId: string) {
    await assertCourseAccess(user, courseId);
    return this.getCourseCurriculum(courseId);
  }

  async getCourseCurriculum(courseId: string): Promise<TeacherCurriculum> {
    const mods = await db
      .select()
      .from(modules)
      .where(eq(modules.courseId, courseId))
      .orderBy(asc(modules.displayOrder));
    const allLessons = mods.length
      ? await db
          .select()
          .from(lessons)
          .where(
            and(
              inArray(lessons.moduleId, mods.map((m) => m.id)),
              isNull(lessons.groupId),
            ),
          )
          .orderBy(asc(lessons.displayOrder))
      : [];
    const lessonIds = allLessons.map((l) => l.id);
    const modIds = mods.map((m) => m.id);
    const quizTargets = [
      eq(quizzes.courseId, courseId),
      ...(modIds.length ? [inArray(quizzes.moduleId, modIds)] : []),
      ...(lessonIds.length ? [inArray(quizzes.lessonId, lessonIds)] : []),
    ];
    const quizRows = await db.select().from(quizzes).where(or(...quizTargets));
    const questionRows = quizRows.length
      ? await db
          .select()
          .from(quizQuestions)
          .where(inArray(quizQuestions.quizId, quizRows.map((q) => q.id)))
          .orderBy(asc(quizQuestions.displayOrder))
      : [];
    const attachments = lessonIds.length
      ? await db
          .select()
          .from(lessonAttachments)
          .where(inArray(lessonAttachments.lessonId, lessonIds))
      : [];
    const imageUrls = new Map<string, string | null>();
    for (const key of new Set(
      questionRows.map((q) => q.imageKey).filter((k): k is string => !!k),
    )) {
      try {
        imageUrls.set(key, await this.storage.presignedGet(key));
      } catch {
        imageUrls.set(key, null);
      }
    }
    const withQuestions = (quiz: (typeof quizRows)[number]) => ({
      ...serializeQuiz(quiz),
      questions: questionRows
        .filter((q) => q.quizId === quiz.id)
        .map((q) =>
          serializeTeacherQuizQuestion(
            q,
            q.imageKey ? imageUrls.get(q.imageKey) ?? null : null,
          ),
        ),
    });
    const byOrder = (a: (typeof quizRows)[number], b: (typeof quizRows)[number]) =>
      a.displayOrder - b.displayOrder || a.id.localeCompare(b.id);
    return {
      quizzes: quizRows
        .filter((q) => q.courseId === courseId)
        .sort(byOrder)
        .map(withQuestions),
      modules: mods.map((m) => ({
        ...serializeModule(m),
        quizzes: quizRows
          .filter((q) => q.moduleId === m.id)
          .sort(byOrder)
          .map(withQuestions),
        lessons: allLessons
          .filter((l) => l.moduleId === m.id)
          .map((l) => ({
            ...serializeLesson(l),
            quizzes: quizRows
              .filter((q) => q.lessonId === l.id)
              .sort(byOrder)
              .map(withQuestions),
            attachments: attachments
              .filter((a) => a.lessonId === l.id)
              .map(serializeAttachment),
          })),
      })),
    };
  }

  async deleteLesson(user: TeacherActor, lessonId: string) {
    const [lesson] = await db.select().from(lessons).where(eq(lessons.id, lessonId));
    if (!lesson) throw new NotFoundException('Lesson not found');
    const [mod] = await db.select().from(modules).where(eq(modules.id, lesson.moduleId));
    const course = await assertCourseAccess(user, mod.courseId);
    if (lesson.groupId !== null) {
      throw new BadRequestException('Group extra lessons must be managed from the group pacing tab');
    }
    await db.delete(lessons).where(eq(lessons.id, lessonId));
    await this.entitlementsService.invalidateCache(course.teacherId);
    await this.admin.audit(user.id, 'lesson.delete', 'lesson', lessonId, {
      moduleId: mod.id,
      title: lesson.title,
    });
    return { ok: true };
  }

  async deleteModule(user: TeacherActor, moduleId: string) {
    const [mod] = await db.select().from(modules).where(eq(modules.id, moduleId));
    if (!mod) throw new NotFoundException('Module not found');
    const course = await assertCourseAccess(user, mod.courseId);
    const [extraLesson] = await db
      .select({ id: lessons.id })
      .from(lessons)
      .where(and(eq(lessons.moduleId, moduleId), isNotNull(lessons.groupId)))
      .limit(1);
    if (extraLesson) {
      throw new BadRequestException(
        'Cannot delete module containing group extra lessons. Move or delete them first.',
      );
    }
    await db.delete(modules).where(eq(modules.id, moduleId));
    await this.entitlementsService.invalidateCache(course.teacherId);
    return { ok: true };
  }
}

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
import { and, asc, count, desc, eq, ilike, inArray, isNotNull, isNull } from 'drizzle-orm';
import { db } from '../../db';
import { parsePagination, setPaginationHeaders } from '../../lib/pagination';
import { TeacherEntitlementsService } from '../teacher/teacher-entitlements.service';
import { RedisService } from '../redis/redis.service';
import { CACHE_KEYS, CACHE_TTL_SEC, invalidatePublicTeacherCaches } from '../redis/cache-keys';
import {
  categories,
  courses,
  grades,
  groupStudents,
  groups,
  semesters,
  users,
} from '../../db/schema';
import type { CategoryItem, GradeItem } from '../../../shared/api';
import { isCountryCode, type Country } from '../../../shared/countries';
import {
  serializeAdminCourseRow,
  serializeAdminGroupRow,
  serializeCategory,
  serializeCourse,
  serializeGrade,
} from '../../lib/serializers';

/** Manages admin overview metrics, courses, groups, and taxonomy (grades, semesters, categories). */
@Injectable()
export class AdminContentService {
  constructor(
    @Inject(forwardRef(() => TeacherEntitlementsService))
    private readonly entitlements: TeacherEntitlementsService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  async overview() {
    const [
      [teachers],
      [students],
      [allCourses],
      [academic],
      [general],
      [allGroups],
      [activeGroups],
    ] = await Promise.all([
      db
        .select({ c: count() })
        .from(users)
        .where(and(eq(users.role, 'TEACHER'), isNull(users.deletedAt))),
      db
        .select({ c: count() })
        .from(users)
        .where(and(eq(users.role, 'STUDENT'), isNull(users.deletedAt))),
      db.select({ c: count() }).from(courses).where(isNull(courses.deletedAt)),
      db
        .select({ c: count() })
        .from(courses)
        .where(and(eq(courses.courseType, 'ACADEMIC'), isNull(courses.deletedAt))),
      db
        .select({ c: count() })
        .from(courses)
        .where(and(eq(courses.courseType, 'GENERAL'), isNull(courses.deletedAt))),
      db
        .select({ c: count() })
        .from(groups)
        .innerJoin(courses, eq(groups.courseId, courses.id))
        .where(and(isNull(groups.deletedAt), isNull(courses.deletedAt))),
      db
        .select({ c: count() })
        .from(groups)
        .innerJoin(courses, eq(groups.courseId, courses.id))
        .where(
          and(
            eq(groups.isActive, true),
            isNull(groups.deletedAt),
            isNull(courses.deletedAt),
          ),
        ),
    ]);
    return {
      totalTeachers: Number(teachers.c),
      totalStudents: Number(students.c),
      totalCourses: Number(allCourses.c),
      academicCourses: Number(academic.c),
      generalCourses: Number(general.c),
      totalGroups: Number(allGroups.c),
      activeGroups: Number(activeGroups.c),
    };
  }

  async listCourses(
    filters: {
      name?: string;
      courseType?: 'ACADEMIC' | 'GENERAL';
      gradeId?: string;
      categoryId?: string;
      teacherId?: string;
      deleted?: string;
      page?: string;
      limit?: string;
    },
    res?: Response,
  ) {
    const { page, limit, offset } = parsePagination(filters);
    const conditions = [
      filters.deleted === 'true' ? isNotNull(courses.deletedAt) : isNull(courses.deletedAt),
    ];
    if (filters.name) conditions.push(ilike(courses.title, `%${filters.name}%`));
    if (filters.courseType) conditions.push(eq(courses.courseType, filters.courseType));
    if (filters.gradeId) conditions.push(eq(courses.gradeId, filters.gradeId));
    if (filters.categoryId) conditions.push(eq(courses.categoryId, filters.categoryId));
    if (filters.teacherId) conditions.push(eq(courses.teacherId, filters.teacherId));
    const whereClause = conditions.length ? and(...conditions) : undefined;
    const [[totalRow], rows] = await Promise.all([
      db
        .select({ total: count() })
        .from(courses)
        .innerJoin(users, eq(courses.teacherId, users.id))
        .where(whereClause),
      db
        .select({
          course: courses,
          teacherName: users.name,
          categoryName: categories.name,
          gradeName: grades.name,
        })
        .from(courses)
        .innerJoin(users, eq(courses.teacherId, users.id))
        .leftJoin(categories, eq(courses.categoryId, categories.id))
        .leftJoin(grades, eq(courses.gradeId, grades.id))
        .where(whereClause)
        .orderBy(desc(courses.createdAt))
        .limit(limit)
        .offset(offset),
    ]);
    setPaginationHeaders(res, { total: Number(totalRow?.total ?? 0), page, limit });
    const courseIds = rows.map((r) => r.course.id);
    const groupRows = courseIds.length
      ? await db
          .select()
          .from(groups)
          .where(and(inArray(groups.courseId, courseIds), isNull(groups.deletedAt)))
      : [];
    const groupIds = groupRows.map((g) => g.id);
    const counts = groupIds.length
      ? await db
          .select({ groupId: groupStudents.groupId, c: count() })
          .from(groupStudents)
          .innerJoin(users, eq(groupStudents.studentId, users.id))
          .where(and(inArray(groupStudents.groupId, groupIds), isNull(users.deletedAt)))
          .groupBy(groupStudents.groupId)
      : [];
    return rows.map((r) =>
      serializeAdminCourseRow({
        course: r.course,
        teacherName: r.teacherName,
        categoryName: r.categoryName,
        gradeName: r.gradeName,
        groups: groupRows
          .filter((g) => g.courseId === r.course.id)
          .map((g) => ({
            id: g.id,
            name: g.name,
            joinCode: g.joinCode,
            studentCount: Number(counts.find((c) => c.groupId === g.id)?.c ?? 0),
          })),
      }),
    );
  }

  async createCourse(dto: {
    title: string;
    teacherId: string;
    courseType: 'ACADEMIC' | 'GENERAL';
    gradeId?: string;
    semester?: string;
    categoryId?: string;
  }) {
    await this.assertTeacher(dto.teacherId);
    if (dto.courseType === 'ACADEMIC' && !dto.gradeId) {
      throw new BadRequestException('Academic courses need a grade');
    }
    if (dto.courseType === 'GENERAL' && !dto.categoryId) {
      throw new BadRequestException('General courses need a specialization');
    }
    const [course] = await db
      .insert(courses)
      .values({
        title: dto.title,
        teacherId: dto.teacherId,
        courseType: dto.courseType,
        gradeId: dto.courseType === 'ACADEMIC' ? dto.gradeId : null,
        categoryId: dto.courseType === 'GENERAL' ? dto.categoryId : null,
        semester: dto.semester?.trim() || null,
      })
      .returning();
    await invalidatePublicTeacherCaches(this.redis);
    return serializeCourse(course);
  }

  async updateCourse(
    courseId: string,
    dto: {
      title?: string;
      teacherId?: string;
      courseType?: 'ACADEMIC' | 'GENERAL';
      gradeId?: string | null;
      semester?: string | null;
      categoryId?: string | null;
    },
  ) {
    const [course] = await db.select().from(courses).where(eq(courses.id, courseId));
    if (!course || course.deletedAt) throw new NotFoundException('Course not found');
    if (dto.teacherId) await this.assertTeacher(dto.teacherId);
    const courseType = dto.courseType ?? course.courseType;
    const gradeId = dto.gradeId !== undefined ? dto.gradeId : course.gradeId;
    const categoryId = dto.categoryId !== undefined ? dto.categoryId : course.categoryId;
    if (courseType === 'ACADEMIC' && !gradeId) {
      throw new BadRequestException('Academic courses need a grade');
    }
    if (courseType === 'GENERAL' && !categoryId) {
      throw new BadRequestException('General courses need a specialization');
    }
    const [updated] = await db
      .update(courses)
      .set({
        ...(dto.title !== undefined && { title: dto.title }),
        ...(dto.teacherId !== undefined && { teacherId: dto.teacherId }),
        ...(dto.semester !== undefined && { semester: dto.semester?.trim() || null }),
        courseType,
        gradeId: courseType === 'ACADEMIC' ? gradeId : null,
        categoryId: courseType === 'GENERAL' ? categoryId : null,
      })
      .where(eq(courses.id, courseId))
      .returning();
    await invalidatePublicTeacherCaches(this.redis);
    return serializeCourse(updated);
  }

  private async assertTeacher(teacherId: string) {
    const [teacher] = await db
      .select({ id: users.id })
      .from(users)
      .where(
        and(eq(users.id, teacherId), eq(users.role, 'TEACHER'), isNull(users.deletedAt)),
      );
    if (!teacher) throw new NotFoundException('Teacher not found');
  }

  async listGroups(
    filters: { deleted?: string; courseId?: string; page?: string; limit?: string } = {},
    res?: Response,
  ) {
    const { page, limit, offset } = parsePagination(filters);
    const deleted = filters.deleted === 'true';
    const conditions = [
      deleted ? isNotNull(groups.deletedAt) : isNull(groups.deletedAt),
      ...(deleted ? [] : [isNull(courses.deletedAt)]),
    ];
    if (filters.courseId) conditions.push(eq(groups.courseId, filters.courseId));
    const whereClause = and(...conditions);
    const [[totalRow], rows] = await Promise.all([
      db
        .select({ total: count() })
        .from(groups)
        .innerJoin(courses, eq(groups.courseId, courses.id))
        .where(whereClause),
      db
        .select({
          id: groups.id,
          name: groups.name,
          joinCode: groups.joinCode,
          isActive: groups.isActive,
          courseId: groups.courseId,
          courseTitle: courses.title,
          deletedAt: groups.deletedAt,
        })
        .from(groups)
        .innerJoin(courses, eq(groups.courseId, courses.id))
        .where(whereClause)
        .orderBy(asc(groups.name))
        .limit(limit)
        .offset(offset),
    ]);
    setPaginationHeaders(res, { total: Number(totalRow?.total ?? 0), page, limit });
    return rows.map(serializeAdminGroupRow);
  }

  async deleteCourse(courseId: string) {
    const [course] = await db.select().from(courses).where(eq(courses.id, courseId));
    if (!course || course.deletedAt) throw new NotFoundException('Course not found');
    await db.update(courses).set({ deletedAt: new Date() }).where(eq(courses.id, courseId));
    await this.entitlements.invalidateCache(course.teacherId);
    await invalidatePublicTeacherCaches(this.redis);
    return { ok: true };
  }

  async restoreCourse(courseId: string) {
    const [course] = await db.select().from(courses).where(eq(courses.id, courseId));
    if (!course || !course.deletedAt) throw new NotFoundException('Deleted course not found');
    await db.update(courses).set({ deletedAt: null }).where(eq(courses.id, courseId));
    await this.entitlements.invalidateCache(course.teacherId);
    await invalidatePublicTeacherCaches(this.redis);
    return { ok: true };
  }

  async deleteGroup(groupId: string) {
    const [row] = await db
      .select({ group: groups, teacherId: courses.teacherId })
      .from(groups)
      .innerJoin(courses, eq(groups.courseId, courses.id))
      .where(eq(groups.id, groupId));
    if (!row || row.group.deletedAt) throw new NotFoundException('Group not found');
    await db.update(groups).set({ deletedAt: new Date() }).where(eq(groups.id, groupId));
    await this.entitlements.invalidateCache(row.teacherId);
    return { ok: true };
  }

  async restoreGroup(groupId: string) {
    const [row] = await db
      .select({ group: groups, teacherId: courses.teacherId })
      .from(groups)
      .innerJoin(courses, eq(groups.courseId, courses.id))
      .where(eq(groups.id, groupId));
    if (!row || !row.group.deletedAt) throw new NotFoundException('Deleted group not found');
    await db
      .update(groups)
      .set({ deletedAt: null })
      .where(eq(groups.id, groupId))
      .catch((error) => {
        if (error?.code === '23505') {
          throw new ConflictException('Group join code is already in use by an active group');
        }
        throw error;
      });
    await this.entitlements.invalidateCache(row.teacherId);
    return { ok: true };
  }

  // ---------- Taxonomy ----------

  async listGrades(country?: string): Promise<GradeItem[]> {
    const validCountry = country && isCountryCode(country) ? country : undefined;
    const cacheKey = CACHE_KEYS.grades(validCountry);
    const cached = await this.redis?.getJson<GradeItem[]>(cacheKey);
    if (cached) return cached;
    const query = db.select().from(grades);
    const rows = validCountry
      ? await query
          .where(eq(grades.country, validCountry))
          .orderBy(asc(grades.displayOrder), asc(grades.nameEn))
      : await query.orderBy(asc(grades.country), asc(grades.displayOrder), asc(grades.nameEn));
    const serialized = rows.map(serializeGrade);
    await this.redis?.setJson(cacheKey, serialized, CACHE_TTL_SEC.taxonomy);
    return serialized;
  }

  async createGrade(dto: {
    name?: string;
    nameAr?: string;
    nameEn?: string;
    country?: Country;
    displayOrder?: number;
  }) {
    const nameEn = dto.nameEn?.trim() || dto.name?.trim() || dto.nameAr?.trim() || '';
    const nameAr = dto.nameAr?.trim() || dto.name?.trim() || dto.nameEn?.trim() || '';
    const name = nameEn || nameAr;
    const [row] = await db
      .insert(grades)
      .values({
        name,
        nameAr,
        nameEn,
        country: dto.country ?? 'OM',
        displayOrder: dto.displayOrder ?? 0,
      })
      .returning();
    await this.redis?.del(...CACHE_KEYS.allGradeKeys);
    return serializeGrade(row);
  }

  async updateGrade(
    id: string,
    dto: {
      name?: string;
      nameAr?: string;
      nameEn?: string;
      country?: Country;
      displayOrder?: number;
    },
  ) {
    const patch: Partial<typeof grades.$inferInsert> = {};
    if (dto.nameEn !== undefined) {
      patch.nameEn = dto.nameEn;
      patch.name = dto.nameEn;
    } else if (dto.name !== undefined) {
      patch.name = dto.name;
      patch.nameEn = dto.name;
    }
    if (dto.nameAr !== undefined) {
      patch.nameAr = dto.nameAr;
      if (!patch.name) {
        const [existing] = await db.select().from(grades).where(eq(grades.id, id)).limit(1);
        if (existing && !existing.nameEn) {
          patch.name = dto.nameAr;
        }
      }
    }
    if (dto.country !== undefined) patch.country = dto.country;
    if (dto.displayOrder !== undefined) patch.displayOrder = dto.displayOrder;
    const [row] = await db.update(grades).set(patch).where(eq(grades.id, id)).returning();
    if (!row) throw new NotFoundException('Grade not found');
    await this.redis?.del(...CACHE_KEYS.allGradeKeys);
    return serializeGrade(row);
  }

  async deleteGrade(id: string) {
    await db.delete(grades).where(eq(grades.id, id));
    await this.redis?.del(...CACHE_KEYS.allGradeKeys);
    return { ok: true };
  }

  async listSemesters() {
    const cached = await this.redis?.getJson<Array<typeof semesters.$inferSelect>>(
      CACHE_KEYS.semesters,
    );
    if (cached) return cached;
    const rows = await db.select().from(semesters).orderBy(asc(semesters.displayOrder));
    await this.redis?.setJson(CACHE_KEYS.semesters, rows, CACHE_TTL_SEC.taxonomy);
    return rows;
  }

  async createSemester(name: string, displayOrder?: number) {
    const [row] = await db
      .insert(semesters)
      .values({ name, displayOrder: displayOrder ?? 0 })
      .returning();
    await this.redis?.del(CACHE_KEYS.semesters);
    return row;
  }

  async updateSemester(id: string, dto: { name?: string; displayOrder?: number }) {
    const [row] = await db.update(semesters).set(dto).where(eq(semesters.id, id)).returning();
    if (!row) throw new NotFoundException('Semester not found');
    await this.redis?.del(CACHE_KEYS.semesters);
    return row;
  }

  async deleteSemester(id: string) {
    await db.delete(semesters).where(eq(semesters.id, id));
    await this.redis?.del(CACHE_KEYS.semesters);
    return { ok: true };
  }

  async listCategories(): Promise<CategoryItem[]> {
    const cached = await this.redis?.getJson<CategoryItem[]>(CACHE_KEYS.categories);
    if (cached) return cached;
    const rows = await db
      .select()
      .from(categories)
      .orderBy(asc(categories.nameEn), asc(categories.name));
    const serialized = rows.map(serializeCategory);
    await this.redis?.setJson(CACHE_KEYS.categories, serialized, CACHE_TTL_SEC.taxonomy);
    return serialized;
  }

  async createCategory(dto: { name?: string; nameAr?: string; nameEn?: string }) {
    const nameEn = dto.nameEn?.trim() || dto.name?.trim() || dto.nameAr?.trim() || '';
    const nameAr = dto.nameAr?.trim() || dto.name?.trim() || dto.nameEn?.trim() || '';
    const name = nameEn || nameAr;
    const [row] = await db
      .insert(categories)
      .values({ name, nameAr, nameEn })
      .returning();
    await this.redis?.del(CACHE_KEYS.categories);
    return serializeCategory(row);
  }

  async updateCategory(id: string, dto: { name?: string; nameAr?: string; nameEn?: string }) {
    const patch: Partial<typeof categories.$inferInsert> = {};
    if (dto.nameEn !== undefined) {
      patch.nameEn = dto.nameEn;
      patch.name = dto.nameEn;
    } else if (dto.name !== undefined) {
      patch.name = dto.name;
      patch.nameEn = dto.name;
    }
    if (dto.nameAr !== undefined) {
      patch.nameAr = dto.nameAr;
    }
    const [row] = await db
      .update(categories)
      .set(patch)
      .where(eq(categories.id, id))
      .returning();
    if (!row) throw new NotFoundException('Category not found');
    await this.redis?.del(CACHE_KEYS.categories);
    return serializeCategory(row);
  }

  async deleteCategory(id: string) {
    await db.delete(categories).where(eq(categories.id, id));
    await this.redis?.del(CACHE_KEYS.categories);
    return { ok: true };
  }
}

import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { db } from '../../db';
import {
  courses,
  groups,
  groupStudents,
  parentStudents,
  teacherReviews,
  users,
} from '../../db/schema';
import {
  serializePublicTeacherReview,
  serializeTeacherReview,
} from '../../lib/serializers';
import { RedisService } from '../redis/redis.service';
import { invalidatePublicTeacherCaches } from '../redis/cache-keys';
import type {
  PaginatedTeacherReviews,
  PublicTeacherReview,
  TeacherReviewItem,
  TeacherReviewStatus,
} from '../../../shared/api';

@Injectable()
export class ReviewsService {
  constructor(@Optional() private readonly redis?: RedisService) {}

  private async invalidateTeacherLanding(teacherId: string) {
    const [teacher] = await db
      .select({ landingSlug: users.landingSlug })
      .from(users)
      .where(eq(users.id, teacherId))
      .limit(1);
    await invalidatePublicTeacherCaches(this.redis, teacher?.landingSlug);
  }

  private async assertStudentEnrolledWithTeacher(studentId: string, teacherId: string) {
    const [enrolled] = await db
      .select({ id: groupStudents.id })
      .from(groupStudents)
      .innerJoin(groups, eq(groupStudents.groupId, groups.id))
      .innerJoin(courses, eq(groups.courseId, courses.id))
      .where(
        and(
          eq(groupStudents.studentId, studentId),
          eq(courses.teacherId, teacherId),
          isNull(groups.deletedAt),
          isNull(courses.deletedAt),
        ),
      )
      .limit(1);
    if (!enrolled) {
      throw new ForbiddenException('You can only review teachers whose courses you are enrolled in');
    }
  }

  private async assertParentLinkedToTeacher(parentId: string, teacherId: string) {
    const [enrolled] = await db
      .select({ id: groupStudents.id })
      .from(parentStudents)
      .innerJoin(groupStudents, eq(groupStudents.studentId, parentStudents.studentId))
      .innerJoin(groups, eq(groupStudents.groupId, groups.id))
      .innerJoin(courses, eq(groups.courseId, courses.id))
      .where(
        and(
          eq(parentStudents.parentId, parentId),
          isNull(parentStudents.deletedAt),
          eq(courses.teacherId, teacherId),
          isNull(groups.deletedAt),
          isNull(courses.deletedAt),
        ),
      )
      .limit(1);
    if (!enrolled) {
      throw new ForbiddenException('You can only review teachers linked to your enrolled child');
    }
  }

  async submitReview(
    authorId: string,
    authorRole: 'STUDENT' | 'PARENT',
    teacherId: string,
    dto: { rating: number; comment: string },
  ): Promise<TeacherReviewItem> {
    const [teacher] = await db
      .select({ id: users.id, role: users.role })
      .from(users)
      .where(and(eq(users.id, teacherId), eq(users.role, 'TEACHER'), isNull(users.deletedAt)))
      .limit(1);
    if (!teacher) throw new NotFoundException('Teacher not found');

    if (authorRole === 'STUDENT') {
      await this.assertStudentEnrolledWithTeacher(authorId, teacherId);
    } else {
      await this.assertParentLinkedToTeacher(authorId, teacherId);
    }

    const [author] = await db
      .select({ name: users.name })
      .from(users)
      .where(eq(users.id, authorId))
      .limit(1);
    if (!author) throw new NotFoundException('User not found');

    // Update existing review by this student/parent for this teacher if one exists
    const [existing] = await db
      .select({ id: teacherReviews.id })
      .from(teacherReviews)
      .where(
        and(
          eq(teacherReviews.teacherId, teacherId),
          eq(teacherReviews.studentId, authorId),
        ),
      )
      .limit(1);

    if (existing) {
      const [updated] = await db
        .update(teacherReviews)
        .set({
          authorName: author.name,
          authorRole,
          rating: dto.rating,
          comment: dto.comment.trim(),
          status: 'PENDING',
          updatedAt: new Date(),
        })
        .where(eq(teacherReviews.id, existing.id))
        .returning();
      await this.invalidateTeacherLanding(teacherId);
      return serializeTeacherReview(updated);
    }

    const [created] = await db
      .insert(teacherReviews)
      .values({
        teacherId,
        studentId: authorId,
        authorName: author.name,
        authorRole,
        rating: dto.rating,
        comment: dto.comment.trim(),
        status: 'PENDING',
      })
      .returning();

    return serializeTeacherReview(created);
  }

  async listTeacherReviews(
    teacherId: string,
    page = 1,
    limit = 10,
  ): Promise<PaginatedTeacherReviews> {
    const safePage = Math.max(1, page);
    const safeLimit = Math.min(50, Math.max(1, limit));
    const offset = (safePage - 1) * safeLimit;
    const whereCond = eq(teacherReviews.teacherId, teacherId);

    const [rows, [countRow]] = await Promise.all([
      db
        .select()
        .from(teacherReviews)
        .where(whereCond)
        .orderBy(desc(teacherReviews.createdAt))
        .limit(safeLimit)
        .offset(offset),
      db
        .select({ total: sql<number>`count(*)::int` })
        .from(teacherReviews)
        .where(whereCond),
    ]);

    const total = countRow?.total ?? 0;
    return {
      items: rows.map(serializeTeacherReview),
      pagination: {
        page: safePage,
        limit: safeLimit,
        total,
        totalPages: Math.max(1, Math.ceil(total / safeLimit)),
      },
    };
  }

  async createTeacherAddedReview(
    teacherId: string,
    dto: { authorName: string; rating: number; comment: string },
  ): Promise<TeacherReviewItem> {
    if (!dto.comment.trim()) throw new BadRequestException('Comment is required');
    const [created] = await db
      .insert(teacherReviews)
      .values({
        teacherId,
        studentId: null,
        authorName: dto.authorName.trim(),
        authorRole: 'TEACHER_ADDED',
        rating: dto.rating,
        comment: dto.comment.trim(),
        status: 'APPROVED',
      })
      .returning();
    await this.invalidateTeacherLanding(teacherId);
    return serializeTeacherReview(created);
  }

  async moderateReview(
    teacherId: string,
    reviewId: string,
    status: TeacherReviewStatus,
  ): Promise<TeacherReviewItem> {
    const [updated] = await db
      .update(teacherReviews)
      .set({ status, updatedAt: new Date() })
      .where(and(eq(teacherReviews.id, reviewId), eq(teacherReviews.teacherId, teacherId)))
      .returning();
    if (!updated) throw new NotFoundException('Review not found');
    await this.invalidateTeacherLanding(teacherId);
    return serializeTeacherReview(updated);
  }

  async deleteReview(teacherId: string, reviewId: string): Promise<{ ok: true }> {
    const [deleted] = await db
      .delete(teacherReviews)
      .where(and(eq(teacherReviews.id, reviewId), eq(teacherReviews.teacherId, teacherId)))
      .returning({ id: teacherReviews.id });
    if (!deleted) throw new NotFoundException('Review not found');
    await this.invalidateTeacherLanding(teacherId);
    return { ok: true };
  }

  async getPublicApprovedReviews(
    teacherId: string,
  ): Promise<{ reviews: PublicTeacherReview[]; ratingAverage: number | null; ratingCount: number }> {
    const approvedCond = and(
      eq(teacherReviews.teacherId, teacherId),
      eq(teacherReviews.status, 'APPROVED'),
    );

    const [rows, [agg]] = await Promise.all([
      db
        .select()
        .from(teacherReviews)
        .where(approvedCond)
        .orderBy(desc(teacherReviews.createdAt))
        .limit(50),
      db
        .select({
          cnt: sql<number>`count(*)::int`,
          avg: sql<number | null>`avg(${teacherReviews.rating})::float`,
        })
        .from(teacherReviews)
        .where(approvedCond),
    ]);

    const ratingCount = agg?.cnt ?? 0;
    const ratingAverage =
      ratingCount > 0 && agg?.avg != null ? Math.round(agg.avg * 10) / 10 : null;

    return {
      reviews: rows.map(serializePublicTeacherReview),
      ratingAverage,
      ratingCount,
    };
  }

  /** Lists teachers a student is currently enrolled with so they can leave a review. */
  async listReviewableTeachersForStudent(studentId: string) {
    const rows = await db
      .select({
        teacherId: users.id,
        teacherName: users.name,
        landingSlug: users.landingSlug,
      })
      .from(groupStudents)
      .innerJoin(groups, eq(groupStudents.groupId, groups.id))
      .innerJoin(courses, eq(groups.courseId, courses.id))
      .innerJoin(users, eq(courses.teacherId, users.id))
      .where(
        and(
          eq(groupStudents.studentId, studentId),
          isNull(groups.deletedAt),
          isNull(courses.deletedAt),
          isNull(users.deletedAt),
        ),
      )
      .groupBy(users.id, users.name, users.landingSlug);

    const existing = await db
      .select()
      .from(teacherReviews)
      .where(eq(teacherReviews.studentId, studentId));
    const existingByTeacher = new Map(existing.map((r) => [r.teacherId, serializeTeacherReview(r)]));

    return rows.map((r) => ({
      ...r,
      myReview: existingByTeacher.get(r.teacherId) ?? null,
    }));
  }
}

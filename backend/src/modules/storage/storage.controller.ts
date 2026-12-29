import { Body, Controller, Delete, Get, Injectable, Module, Param, Post, Query, Req, Res } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { ZodBodyPipe, PresignedUploadDto, AttachDto, AvatarUploadDto, BannerUploadDto, CourseImageUploadDto, QuestionBankImageUploadDto, QuizImageUploadDto, DeleteUploadDto } from '../../lib/schemas';
import { z } from 'zod';
import type { Request, Response } from 'express';
import { and, eq, inArray, isNull } from 'drizzle-orm';
import { db } from '../../db';
import {
  courses,
  groupHomeworkAccess,
  groupLessonAccess,
  groupStudents,
  groups,
  homework,
  homeworkSubmissions,
  lessonAttachments,
  lessons,
  modules,
  parentStudents,
} from '../../db/schema';
import { Roles } from '../../auth/roles.decorator';
import {
  ALLOWED_ATTACHMENT_MIME_TYPES,
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_ATTACHMENT_BYTES,
  MAX_AVATAR_BYTES,
  MAX_BANNER_BYTES,
  MAX_COURSE_IMAGE_BYTES,
  MAX_QUIZ_IMAGE_BYTES,
  StorageService,
} from './storage.service';
import { TeacherEntitlementsService } from '../teacher/teacher-entitlements.service';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { serializeAttachment } from '../../lib/serializers';

@Controller()
@Injectable()
export class StorageController {
  constructor(
    private storage: StorageService,
    private entitlementsService: TeacherEntitlementsService,
  ) {}

  @Roles('TEACHER')
  @Post('api/storage/presigned-upload')
  async presignedUpload(
    @Req() req: Request,
    @Body(new ZodBodyPipe(PresignedUploadDto))
    dto: z.infer<typeof PresignedUploadDto>,
  ) {
    const course = await this.teacherCourse(req.user!, dto.lessonId);
    if (course.id !== dto.courseId) {
      throw new ForbiddenException('Lesson/course mismatch');
    }
    if (dto.fileSizeBytes && dto.fileSizeBytes > 0) {
      await this.entitlementsService.assertCanUploadStorage(req.user!.id, dto.fileSizeBytes);
    }
    const objectKey = StorageService.buildObjectKey(dto.courseId, dto.lessonId, dto.fileName);
    const uploadUrl = await this.storage.presignedPut(objectKey, {
      contentType: dto.mimeType,
      contentLength: dto.fileSizeBytes,
      maxSizeBytes: MAX_ATTACHMENT_BYTES,
      allowedMimeTypes: ALLOWED_ATTACHMENT_MIME_TYPES,
    });
    return { objectKey, uploadUrl };
  }

  @Roles('TEACHER')
  @Post('api/storage/course-image')
  async courseImageUpload(
    @Req() req: Request,
    @Body(new ZodBodyPipe(CourseImageUploadDto))
    dto: z.infer<typeof CourseImageUploadDto>,
  ) {
    const [course] = await db
      .select()
      .from(courses)
      .where(and(eq(courses.id, dto.courseId), isNull(courses.deletedAt)));
    if (!course) throw new NotFoundException('Course not found');
    if (course.teacherId !== req.user!.id) throw new ForbiddenException('Not your course');
    const objectKey = StorageService.buildCourseImageKey(dto.courseId, dto.fileName);
    const uploadUrl = await this.storage.presignedPut(objectKey, {
      contentType: dto.mimeType,
      contentLength: dto.fileSizeBytes,
      maxSizeBytes: MAX_COURSE_IMAGE_BYTES,
      allowedMimeTypes: ALLOWED_IMAGE_MIME_TYPES,
    });
    return { objectKey, uploadUrl };
  }

  @Roles('TEACHER')
  @Post('api/storage/quiz-image')
  async quizImageUpload(
    @Req() req: Request,
    @Body(new ZodBodyPipe(QuizImageUploadDto))
    dto: z.infer<typeof QuizImageUploadDto>,
  ) {
    const [course] = await db
      .select()
      .from(courses)
      .where(and(eq(courses.id, dto.courseId), isNull(courses.deletedAt)));
    if (!course) throw new NotFoundException('Course not found');
    if (course.teacherId !== req.user!.id) throw new ForbiddenException('Not your course');
    const objectKey = StorageService.buildQuizImageKey(dto.courseId, dto.fileName);
    const uploadUrl = await this.storage.presignedPut(objectKey, {
      contentType: dto.mimeType,
      contentLength: dto.fileSizeBytes,
      maxSizeBytes: MAX_QUIZ_IMAGE_BYTES,
      allowedMimeTypes: ALLOWED_IMAGE_MIME_TYPES,
    });
    return { objectKey, uploadUrl };
  }

  @Roles('TEACHER')
  @Post('api/storage/question-bank-image')
  async questionBankImageUpload(
    @Req() req: Request,
    @Body(new ZodBodyPipe(QuestionBankImageUploadDto))
    dto: z.infer<typeof QuestionBankImageUploadDto>,
  ) {
    const safeName = dto.fileName.replace(/[^\w.\-]/g, '_');
    const objectKey = `question-bank/${req.user!.id}/${randomUUID()}-${safeName}`;
    const uploadUrl = await this.storage.presignedPut(objectKey, {
      contentType: dto.mimeType,
      contentLength: dto.fileSizeBytes,
      maxSizeBytes: MAX_QUIZ_IMAGE_BYTES,
      allowedMimeTypes: ALLOWED_IMAGE_MIME_TYPES,
    });
    return { objectKey, uploadUrl };
  }

  @Roles('TEACHER')
  @Post('api/storage/banner')
  async bannerUpload(
    @Req() req: Request,
    @Body(new ZodBodyPipe(BannerUploadDto))
    dto: z.infer<typeof BannerUploadDto>,
  ) {
    const objectKey = StorageService.buildBannerKey(req.user!.id, dto.fileName);
    const uploadUrl = await this.storage.presignedPut(objectKey, {
      contentType: dto.mimeType,
      contentLength: dto.fileSizeBytes,
      maxSizeBytes: MAX_BANNER_BYTES,
      allowedMimeTypes: ALLOWED_IMAGE_MIME_TYPES,
    });
    return { objectKey, uploadUrl };
  }

  @Roles('TEACHER', 'STUDENT', 'ADMIN', 'PARENT')
  @Post('api/storage/avatar')
  async avatarUpload(
    @Req() req: Request,
    @Body(new ZodBodyPipe(AvatarUploadDto))
    dto: z.infer<typeof AvatarUploadDto>,
  ) {
    const objectKey = StorageService.buildAvatarKey(req.user!.id, dto.fileName);
    const uploadUrl = await this.storage.presignedPut(objectKey, {
      contentType: dto.mimeType,
      contentLength: dto.fileSizeBytes,
      maxSizeBytes: MAX_AVATAR_BYTES,
      allowedMimeTypes: ALLOWED_IMAGE_MIME_TYPES,
    });
    return { objectKey, uploadUrl };
  }

  @Roles('TEACHER', 'STUDENT', 'ADMIN', 'PARENT')
  @Delete('api/storage/uploaded')
  async deleteUploaded(
    @Req() req: Request,
    @Body(new ZodBodyPipe(DeleteUploadDto)) dto: z.infer<typeof DeleteUploadDto>,
  ) {
    const key = dto.objectKey;
    const user = req.user!;
    const ownPrefixes = [
      `avatars/${user.id}/`,
      `banners/${user.id}/`,
      `question-bank/${user.id}/`,
    ];
    if (!ownPrefixes.some((prefix) => key.startsWith(prefix))) {
      if (!key.startsWith('courses/')) {
        throw new ForbiddenException('Cannot delete this object');
      }
      const courseId = key.split('/')[1];
      const [course] = await db
        .select()
        .from(courses)
        .where(and(eq(courses.id, courseId), isNull(courses.deletedAt)));
      if (!course) throw new NotFoundException('Course not found');
      if (course.teacherId !== user.id) throw new ForbiddenException('Not your course');
    }
    await this.storage.deleteObject(key);
    return { ok: true };
  }

  @Roles('TEACHER')
  @Post('api/storage/attachments')
  async attach(
    @Req() req: Request,
    @Body(new ZodBodyPipe(AttachDto))
    dto: z.infer<typeof AttachDto>,
  ) {
    const { course, lessonGroupId } = await this.teacherLessonInfo(req.user!, dto.lessonId);
    if (dto.fileSizeBytes && dto.fileSizeBytes > 0) {
      await this.entitlementsService.assertCanUploadStorage(req.user!.id, dto.fileSizeBytes);
    }
    if (dto.objectKey) {
      const prefix = `courses/${course.id}/lessons/${dto.lessonId}/`;
      if (!dto.objectKey.startsWith(prefix)) {
        throw new ForbiddenException('Object does not belong to this lesson');
      }
    }
    if (dto.groupId) {
      const [group] = await db
        .select()
        .from(groups)
        .where(
          and(
            eq(groups.id, dto.groupId),
            eq(groups.courseId, course.id),
            isNull(groups.deletedAt),
          ),
        );
      if (!group) throw new ForbiddenException('Group not in this course');
      if (lessonGroupId && dto.groupId !== lessonGroupId) {
        throw new ForbiddenException('Attachment group does not match lesson group');
      }
    }
    let resolvedSizeBytes = dto.fileSizeBytes;
    let resolvedMimeType = dto.mimeType;
    if (dto.objectKey) {
      if (dto.mimeType) {
        StorageService.validateUploadSpec({
          mimeType: dto.mimeType,
          allowedMimeTypes: ALLOWED_ATTACHMENT_MIME_TYPES,
        });
      }
      if (dto.fileSizeBytes !== undefined) {
        StorageService.validateUploadSpec({
          fileSizeBytes: dto.fileSizeBytes,
          maxSizeBytes: MAX_ATTACHMENT_BYTES,
        });
      }
      const verified = await this.storage.verifyUploadedObject(dto.objectKey, {
        maxSizeBytes: MAX_ATTACHMENT_BYTES,
        allowedMimeTypes: ALLOWED_ATTACHMENT_MIME_TYPES,
      });
      if (verified?.contentLength !== undefined) {
        resolvedSizeBytes = verified.contentLength;
        await this.entitlementsService.assertCanUploadStorage(req.user!.id, verified.contentLength);
      }
      if (!resolvedMimeType && verified?.contentType) {
        resolvedMimeType = verified.contentType;
      }
    }
    const [row] = await db
      .insert(lessonAttachments)
      .values({
        lessonId: dto.lessonId,
        groupId: dto.groupId ?? lessonGroupId ?? null,
        title: dto.title,
        r2ObjectKey: dto.objectKey ?? null,
        url: dto.url ?? null,
        fileType: dto.url
          ? StorageService.isVideoLink(dto.url) ? 'VIDEO' : 'LINK'
          : StorageService.fileTypeFor(resolvedMimeType),
        fileSizeBytes: resolvedSizeBytes,
        mimeType: resolvedMimeType,
      })
      .returning();
    await this.entitlementsService.invalidateCache(course.teacherId);
    return serializeAttachment(row);
  }

  @Roles('TEACHER')
  @Delete('api/storage/attachments/:id')
  async removeAttachment(@Req() req: Request, @Param('id') id: string) {
    const { attachment: row, course } = await this.readableAttachmentWithCourse(req.user!, id);
    await db.delete(lessonAttachments).where(eq(lessonAttachments.id, id));
    await this.entitlementsService.invalidateCache(course.teacherId);
    if (row.r2ObjectKey) await this.storage.deleteObject(row.r2ObjectKey);
    return { ok: true };
  }

  @Roles('STUDENT', 'TEACHER', 'ADMIN')
  @Get('api/storage/attachments/:id/download')
  async download(
    @Req() req: Request,
    @Param('id') id: string,
    @Query('download') download?: string,
  ) {
    const row = await this.readableAttachment(req.user!, id);
    if (!row.r2ObjectKey) throw new NotFoundException('Attachment has no file');
    return { url: await this.storage.presignedGet(row.r2ObjectKey, download ? row.title : undefined) };
  }

  @Roles('STUDENT', 'TEACHER', 'ADMIN')
  @Get('api/storage/attachments/:id/file')
  async file(
    @Req() req: Request,
    @Param('id') id: string,
    @Query('download') download: string | undefined,
    @Res() res: Response,
  ) {
    const row = await this.readableAttachment(req.user!, id);
    if (!row.r2ObjectKey) throw new NotFoundException('Attachment has no file');
    res.redirect(302, await this.storage.presignedGet(row.r2ObjectKey, download ? row.title : undefined));
  }

  @Roles('STUDENT', 'TEACHER', 'ADMIN', 'PARENT')
  @Get('api/storage/homework/:id/file')
  async homeworkFile(
    @Req() req: Request,
    @Param('id') id: string,
    @Query('download') download: string | undefined,
    @Res() res: Response,
  ) {
    const row = await this.readableHomework(req.user!, id);
    if (!row.r2ObjectKey) throw new NotFoundException('Homework has no file');
    res.redirect(302, await this.storage.presignedGet(row.r2ObjectKey, download ? row.title : undefined));
  }

  @Roles('STUDENT', 'TEACHER', 'ADMIN', 'PARENT')
  @Get('api/storage/homework-submissions/:id/file')
  async submissionFile(
    @Req() req: Request,
    @Param('id') id: string,
    @Query('download') download: string | undefined,
    @Res() res: Response,
  ) {
    const row = await this.readableSubmission(req.user!, id);
    if (!row.r2ObjectKey) throw new NotFoundException('Submission has no file');
    res.redirect(302, await this.storage.presignedGet(row.r2ObjectKey, download ? 'submission' : undefined));
  }

  private async readableHomework(user: { id: string; role: string }, homeworkId: string) {
    const [row] = await db
      .select({
        homework,
        lesson: lessons,
        module: modules,
        course: courses,
      })
      .from(homework)
      .innerJoin(lessons, eq(homework.lessonId, lessons.id))
      .innerJoin(modules, eq(lessons.moduleId, modules.id))
      .innerJoin(courses, eq(modules.courseId, courses.id))
      .where(and(eq(homework.id, homeworkId), isNull(courses.deletedAt)));
    if (!row) throw new NotFoundException('Homework not found');

    if (user.role === 'ADMIN') {
      return row.homework;
    }

    if (user.role === 'TEACHER') {
      if (row.course.teacherId !== user.id) {
        throw new ForbiddenException('Not your course');
      }
      return row.homework;
    }

    if (user.role === 'STUDENT') {
      await this.assertStudentCanReadHomework(
        user.id,
        row.homework,
        row.course.id,
        row.lesson.groupId,
      );
      return row.homework;
    }

    if (user.role === 'PARENT') {
      await this.assertParentCanReadHomework(
        user.id,
        row.homework,
        row.course.id,
        row.lesson.groupId,
      );
      return row.homework;
    }

    throw new ForbiddenException('Access denied');
  }

  private async assertStudentCanReadHomework(
    studentId: string,
    hw: typeof homework.$inferSelect,
    courseId: string,
    lessonGroupId: string | null,
  ) {
    if (lessonGroupId && hw.groupId && lessonGroupId !== hw.groupId) {
      throw new ForbiddenException('Homework not for your group');
    }
    const effectiveGroupId = lessonGroupId ?? hw.groupId;
    const enrollments = await db
      .select({ group: groups })
      .from(groupStudents)
      .innerJoin(groups, eq(groupStudents.groupId, groups.id))
      .where(
        and(
          eq(groupStudents.studentId, studentId),
          eq(groups.courseId, courseId),
          eq(groups.isActive, true),
          isNull(groups.deletedAt),
        ),
      );

    const relevant = effectiveGroupId
      ? enrollments.filter((e) => e.group.id === effectiveGroupId)
      : enrollments;
    if (!relevant.length) throw new ForbiddenException('Homework not for your group');

    const overrides = await db
      .select()
      .from(groupLessonAccess)
      .where(
        and(
          eq(groupLessonAccess.lessonId, hw.lessonId),
          inArray(groupLessonAccess.groupId, relevant.map((e) => e.group.id)),
        ),
      );

    const visibleLessonGroups = relevant.filter(
      (enrollment) =>
        !overrides.find(
          (override) =>
            override.groupId === enrollment.group.id && override.isHidden,
        ),
    );
    if (!visibleLessonGroups.length) throw new ForbiddenException('Lesson is hidden for your group');

    const unlockedGroups = visibleLessonGroups.filter(
      (e) =>
        overrides.find((o) => o.groupId === e.group.id)?.isUnlocked ??
        e.group.unlockAllByDefault,
    );
    if (!unlockedGroups.length) throw new ForbiddenException('Lesson is locked for your group');

    const hwAccessList = await db
      .select()
      .from(groupHomeworkAccess)
      .where(
        and(
          eq(groupHomeworkAccess.homeworkId, hw.id),
          inArray(groupHomeworkAccess.groupId, unlockedGroups.map((e) => e.group.id)),
        ),
      );

    const visibleHwGroups = unlockedGroups.filter((e) => {
      const access = hwAccessList.find((a) => a.groupId === e.group.id);
      return !access?.isHidden;
    });

    if (!visibleHwGroups.length) throw new ForbiddenException('Homework is hidden for your group');
  }

  private async assertParentCanReadHomework(
    parentId: string,
    hw: typeof homework.$inferSelect,
    courseId: string,
    lessonGroupId: string | null,
  ) {
    const links = await db
      .select({ studentId: parentStudents.studentId })
      .from(parentStudents)
      .where(
        and(
          eq(parentStudents.parentId, parentId),
          isNull(parentStudents.deletedAt),
        ),
      );

    if (!links.length) throw new ForbiddenException('No active student link');

    let allowed = false;
    for (const link of links) {
      try {
        await this.assertStudentCanReadHomework(link.studentId, hw, courseId, lessonGroupId);
        allowed = true;
        break;
      } catch {
        // try next linked student
      }
    }
    if (!allowed) throw new ForbiddenException('Access denied');
  }

  private async readableSubmission(user: { id: string; role: string }, submissionId: string) {
    const [row] = await db
      .select({
        submission: homeworkSubmissions,
        homework,
        lesson: lessons,
        module: modules,
        course: courses,
      })
      .from(homeworkSubmissions)
      .innerJoin(homework, eq(homeworkSubmissions.homeworkId, homework.id))
      .innerJoin(lessons, eq(homework.lessonId, lessons.id))
      .innerJoin(modules, eq(lessons.moduleId, modules.id))
      .innerJoin(courses, eq(modules.courseId, courses.id))
      .where(and(eq(homeworkSubmissions.id, submissionId), isNull(courses.deletedAt)));

    if (!row) throw new NotFoundException('Submission not found');

    if (user.role === 'ADMIN') {
      return row.submission;
    }

    if (user.role === 'STUDENT') {
      if (row.submission.studentId !== user.id) {
        throw new ForbiddenException('Not your submission');
      }
      return row.submission;
    }

    if (user.role === 'TEACHER') {
      if (row.course.teacherId !== user.id) {
        throw new ForbiddenException('Not your course');
      }
      return row.submission;
    }

    if (user.role === 'PARENT') {
      const [link] = await db
        .select()
        .from(parentStudents)
        .where(
          and(
            eq(parentStudents.parentId, user.id),
            eq(parentStudents.studentId, row.submission.studentId),
            isNull(parentStudents.deletedAt),
          ),
        );
      if (!link) {
        throw new ForbiddenException('Not your child');
      }
      return row.submission;
    }

    throw new ForbiddenException('Access denied');
  }

  private async readableAttachmentWithCourse(user: { id: string; role: string }, id: string) {
    const [row] = await db
      .select()
      .from(lessonAttachments)
      .where(eq(lessonAttachments.id, id));
    if (!row) throw new NotFoundException('Attachment not found');
    const { course, lessonGroupId } = await this.lessonInfo(row.lessonId);

    if (user.role === 'TEACHER' && course.teacherId !== user.id) {
      throw new ForbiddenException('Not your course');
    }
    if (user.role === 'STUDENT') {
      await this.assertStudentCanRead(
        user.id,
        row.lessonId,
        row.groupId,
        course.id,
        lessonGroupId,
      );
    }
    return { attachment: row, course };
  }

  private async readableAttachment(user: { id: string; role: string }, id: string) {
    const { attachment } = await this.readableAttachmentWithCourse(user, id);
    return attachment;
  }

  private async lessonInfo(lessonId: string) {
    const [row] = await db
      .select({ course: courses, lessonGroupId: lessons.groupId })
      .from(lessons)
      .innerJoin(modules, eq(lessons.moduleId, modules.id))
      .innerJoin(courses, eq(modules.courseId, courses.id))
      .where(and(eq(lessons.id, lessonId), isNull(courses.deletedAt)))
      .limit(1);
    if (!row) throw new NotFoundException('Lesson not found');
    return row;
  }

  private async courseForLesson(lessonId: string) {
    return (await this.lessonInfo(lessonId)).course;
  }

  private async teacherLessonInfo(user: { id: string; role: string }, lessonId: string) {
    const info = await this.lessonInfo(lessonId);
    if (info.course.teacherId !== user.id && user.role !== 'ADMIN') {
      throw new ForbiddenException('Not your course');
    }
    return info;
  }

  private async teacherCourse(user: { id: string; role: string }, lessonId: string) {
    return (await this.teacherLessonInfo(user, lessonId)).course;
  }

  private async assertStudentCanRead(
    studentId: string,
    lessonId: string,
    groupId: string | null,
    courseId: string,
    lessonGroupId: string | null = null,
  ) {
    if (lessonGroupId && groupId && lessonGroupId !== groupId) {
      throw new ForbiddenException('Attachment not for your group');
    }
    const effectiveGroupId = lessonGroupId ?? groupId;
    const enrollments = await db
      .select({ group: groups })
      .from(groupStudents)
      .innerJoin(groups, eq(groupStudents.groupId, groups.id))
      .innerJoin(courses, eq(groups.courseId, courses.id))
      .where(
        and(
          eq(groupStudents.studentId, studentId),
          eq(groups.courseId, courseId),
          isNull(groups.deletedAt),
          isNull(courses.deletedAt),
        ),
      );
    const relevant = effectiveGroupId
      ? enrollments.filter((e) => e.group.id === effectiveGroupId)
      : enrollments;
    if (!relevant.length) throw new ForbiddenException('Attachment not for your group');
    const overrides = await db
      .select()
      .from(groupLessonAccess)
      .where(
        and(
          eq(groupLessonAccess.lessonId, lessonId),
          inArray(groupLessonAccess.groupId, relevant.map((e) => e.group.id)),
        ),
      );
    const visible = relevant.filter(
      (enrollment) =>
        !overrides.find(
          (override) =>
            override.groupId === enrollment.group.id && override.isHidden,
        ),
    );
    if (!visible.length) throw new ForbiddenException('Lesson is hidden for your group');
    const unlocked = visible.some(
      (e) =>
        overrides.find((o) => o.groupId === e.group.id)?.isUnlocked ??
        e.group.unlockAllByDefault,
    );
    if (!unlocked) throw new ForbiddenException('Lesson is locked for your group');
  }
}

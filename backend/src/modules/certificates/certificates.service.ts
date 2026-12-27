import { randomBytes } from 'crypto';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { and, desc, eq, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../../db';
import {
  certificates,
  courses,
  groupStudents,
  groups,
  quizAttempts,
  users,
  type Certificate,
} from '../../db/schema';
import { IssueCertificatesDto, RevokeCertificateDto } from '../../lib/schemas';
import { NotificationsService } from '../notifications/notifications.service';
import { NotificationDispatcherService } from '../notifications/notification-dispatcher.service';
import type {
  CertificateDto,
  CertificateStatus,
  PublicCertificateDto,
} from '../../../shared/api';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 32 chars (unbiased with byte % 32)
const MAX_CODE_RETRIES = 5;

function generateVerificationCode(): string {
  const bytes = randomBytes(8);
  let raw = '';
  for (let i = 0; i < 8; i++) {
    raw += CODE_ALPHABET[bytes[i]! & 31];
  }
  return `EMT-${raw.slice(0, 4)}-${raw.slice(4, 8)}`;
}

function isPgUniqueViolation(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } } | null;
  return e?.code === '23505' || e?.cause?.code === '23505';
}

@Injectable()
export class CertificatesService {
  constructor(
    private readonly notifications: NotificationsService,
    @Optional() private readonly dispatcher?: NotificationDispatcherService,
  ) {}

  private serializeCertificate(row: Certificate): CertificateDto {
    const status: CertificateStatus = row.revokedAt ? 'revoked' : 'valid';
    return {
      id: row.id,
      verificationCode: row.verificationCode,
      teacherId: row.teacherId,
      studentId: row.studentId,
      groupId: row.groupId,
      courseId: row.courseId,
      studentName: row.studentName,
      teacherName: row.teacherName,
      courseTitle: row.courseTitle,
      groupName: row.groupName,
      scoreSummary: row.scoreSummary,
      status,
      issuedAt: row.issuedAt.toISOString(),
      revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
      revokedReason: row.revokedReason,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private serializePublicCertificate(row: Certificate): PublicCertificateDto {
    const status: CertificateStatus = row.revokedAt ? 'revoked' : 'valid';
    return {
      verificationCode: row.verificationCode,
      status,
      studentName: row.studentName,
      teacherName: row.teacherName,
      courseTitle: row.courseTitle,
      groupName: row.groupName,
      scoreSummary: row.scoreSummary,
      issuedAt: row.issuedAt.toISOString(),
      revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
      revokedReason: row.revokedReason,
    };
  }

  private async assertTeacherOwnsGroup(teacherId: string, groupId: string) {
    const [row] = await db
      .select({
        group: groups,
        course: courses,
        teacherName: users.name,
      })
      .from(groups)
      .innerJoin(courses, eq(groups.courseId, courses.id))
      .innerJoin(users, eq(courses.teacherId, users.id))
      .where(
        and(
          eq(groups.id, groupId),
          isNull(groups.deletedAt),
          isNull(courses.deletedAt),
          isNull(users.deletedAt),
        ),
      )
      .limit(1);

    if (!row) {
      throw new NotFoundException('Group not found');
    }
    if (row.course.teacherId !== teacherId) {
      throw new ForbiddenException('Not your group');
    }
    return row;
  }

  private async computeScoreSummaries(
    groupId: string,
    studentIds: string[],
  ): Promise<Map<string, string>> {
    if (!studentIds.length) return new Map();

    const attempts = await db
      .select({
        studentId: quizAttempts.studentId,
        quizId: quizAttempts.quizId,
        score: quizAttempts.score,
        maxScore: quizAttempts.maxScore,
      })
      .from(quizAttempts)
      .where(
        and(
          eq(quizAttempts.groupId, groupId),
          inArray(quizAttempts.studentId, studentIds),
          eq(quizAttempts.pending, false),
        ),
      );

    const bestByStudentQuiz = new Map<
      string,
      { score: number; maxScore: number; ratio: number }
    >();
    for (const attempt of attempts) {
      if (attempt.maxScore <= 0) continue;
      const key = `${attempt.studentId}:${attempt.quizId}`;
      const ratio = attempt.score / attempt.maxScore;
      const prev = bestByStudentQuiz.get(key);
      if (!prev || ratio > prev.ratio) {
        bestByStudentQuiz.set(key, {
          score: attempt.score,
          maxScore: attempt.maxScore,
          ratio,
        });
      }
    }

    const totalsByStudent = new Map<string, { score: number; maxScore: number }>();
    for (const [key, best] of bestByStudentQuiz.entries()) {
      const studentId = key.split(':')[0]!;
      const curr = totalsByStudent.get(studentId) ?? { score: 0, maxScore: 0 };
      curr.score += best.score;
      curr.maxScore += best.maxScore;
      totalsByStudent.set(studentId, curr);
    }

    const summaries = new Map<string, string>();
    for (const [studentId, total] of totalsByStudent.entries()) {
      if (total.maxScore > 0) {
        const pct = Math.round((total.score / total.maxScore) * 100);
        summaries.set(studentId, `${pct}%`);
      }
    }
    return summaries;
  }

  async listGroupCertificates(
    teacherId: string,
    groupId: string,
  ): Promise<CertificateDto[]> {
    await this.assertTeacherOwnsGroup(teacherId, groupId);
    const rows = await db
      .select()
      .from(certificates)
      .where(
        and(
          eq(certificates.groupId, groupId),
          eq(certificates.teacherId, teacherId),
        ),
      )
      .orderBy(desc(certificates.issuedAt), desc(certificates.createdAt));
    return rows.map((row) => this.serializeCertificate(row));
  }

  async issueCertificates(
    teacherId: string,
    groupId: string,
    dto: z.infer<typeof IssueCertificatesDto>,
  ): Promise<CertificateDto[]> {
    const { group, course, teacherName } = await this.assertTeacherOwnsGroup(
      teacherId,
      groupId,
    );

    const targetStudentIds = Array.from(
      new Set([
        ...(dto.studentIds ?? []),
        ...(dto.studentId ? [dto.studentId] : []),
      ]),
    );
    if (targetStudentIds.length === 0) {
      throw new BadRequestException('At least one studentId is required');
    }

    const enrolledRows = await db
      .select({
        studentId: users.id,
        studentName: users.name,
      })
      .from(groupStudents)
      .innerJoin(users, eq(groupStudents.studentId, users.id))
      .where(
        and(
          eq(groupStudents.groupId, groupId),
          inArray(groupStudents.studentId, targetStudentIds),
          eq(users.role, 'STUDENT'),
          isNull(users.deletedAt),
        ),
      );

    const studentMap = new Map(
      enrolledRows.map((row) => [row.studentId, row.studentName]),
    );
    const missing = targetStudentIds.filter((id) => !studentMap.has(id));
    if (missing.length > 0) {
      throw new BadRequestException(
        'One or more students are not enrolled in this group',
      );
    }

    const explicitSummary =
      dto.scoreSummary && dto.scoreSummary.trim().length > 0
        ? dto.scoreSummary.trim()
        : null;
    const computedSummaries = explicitSummary
      ? new Map<string, string>()
      : await this.computeScoreSummaries(groupId, targetStudentIds);

    const now = new Date();
    let inserted: Certificate[] = [];

    for (let attempt = 0; attempt < MAX_CODE_RETRIES; attempt++) {
      const batchCodes = new Set<string>();
      const values = targetStudentIds.map((studentId) => {
        let code = generateVerificationCode();
        while (batchCodes.has(code)) {
          code = generateVerificationCode();
        }
        batchCodes.add(code);
        return {
          verificationCode: code,
          teacherId,
          studentId,
          groupId: group.id,
          courseId: course.id,
          studentName: studentMap.get(studentId)!,
          teacherName,
          courseTitle: course.title,
          groupName: group.name,
          scoreSummary: explicitSummary ?? computedSummaries.get(studentId) ?? null,
          issuedAt: now,
        };
      });

      try {
        inserted = await db.transaction((tx) =>
          tx.insert(certificates).values(values).returning(),
        );
        break;
      } catch (err) {
        if (isPgUniqueViolation(err) && attempt < MAX_CODE_RETRIES - 1) {
          continue;
        }
        throw err;
      }
    }

    await Promise.allSettled(
      inserted.map((cert) => {
        const message = `تم إصدار شهادة جديدة لك في دورة "${cert.courseTitle}" (${cert.groupName}) — رمز التحقق: ${cert.verificationCode}`;
        if (this.dispatcher) {
          return this.dispatcher.dispatch({
            teacherId,
            groupId: cert.groupId,
            eventType: 'CERTIFICATE_ISSUED',
            message,
            recipientUserIds: [cert.studentId],
          });
        }
        return this.notifications.sendInApp(cert.studentId, message, 'TEACHER');
      }),
    );

    return inserted.map((row) => this.serializeCertificate(row));
  }

  async revokeCertificate(
    teacherId: string,
    certificateId: string,
    dto: z.infer<typeof RevokeCertificateDto>,
  ): Promise<CertificateDto> {
    const [existing] = await db
      .select()
      .from(certificates)
      .where(eq(certificates.id, certificateId))
      .limit(1);

    if (!existing) {
      throw new NotFoundException('Certificate not found');
    }
    if (existing.teacherId !== teacherId) {
      throw new ForbiddenException('Not your certificate');
    }

    const reason =
      dto.revokedReason !== undefined
        ? dto.revokedReason?.trim() || null
        : existing.revokedReason;

    const [updated] = await db
      .update(certificates)
      .set({
        revokedAt: new Date(),
        revokedReason: reason,
      })
      .where(eq(certificates.id, certificateId))
      .returning();

    return this.serializeCertificate(updated!);
  }

  async listStudentCertificates(studentId: string): Promise<CertificateDto[]> {
    const rows = await db
      .select()
      .from(certificates)
      .where(eq(certificates.studentId, studentId))
      .orderBy(desc(certificates.issuedAt), desc(certificates.createdAt));
    return rows.map((row) => this.serializeCertificate(row));
  }

  async getPublicCertificate(rawCode: string): Promise<PublicCertificateDto> {
    const code = rawCode.trim().toUpperCase();
    if (!code) {
      throw new NotFoundException('Certificate not found');
    }

    const [row] = await db
      .select()
      .from(certificates)
      .where(eq(certificates.verificationCode, code))
      .limit(1);

    if (!row) {
      throw new NotFoundException('Certificate not found');
    }

    return this.serializePublicCertificate(row);
  }
}

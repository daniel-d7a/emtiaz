import { Injectable, Logger, Optional, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { and, eq, isNull } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db } from '../../db';
import { parentReports, parentStudents, users } from '../../db/schema';
import { StudentService } from '../student/student.service';
import { NotificationsService } from './notifications.service';
import { RedisService } from '../redis/redis.service';
import { JobsService } from '../jobs/jobs.service';

export const JOB_MONTHLY_SUMMARY = 'monthly-summary';

@Injectable()
export class MonthlySummaryService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MonthlySummaryService.name);
  private timer?: NodeJS.Timeout;
  private lastRunMonth = '';

  constructor(
    private readonly notifications: NotificationsService,
    private readonly students: StudentService,
    @Optional() private readonly redis?: RedisService,
    @Optional() private readonly jobs?: JobsService,
  ) {}

  onModuleInit() {
    this.jobs?.registerHandler(JOB_MONTHLY_SUMMARY, () => this.executeRun());
    this.timer = setInterval(() => void this.tick(), 6 * 60 * 60 * 1000);
    this.timer.unref?.();
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  private async tick() {
    const now = new Date();
    if (now.getDate() !== 1) return;
    const month = `${now.getFullYear()}-${now.getMonth() + 1}`;
    if (this.lastRunMonth === month) return;
    if (!(await this.acquireRunLock(month))) return;
    this.lastRunMonth = month;
    if (this.jobs) {
      await this.jobs.enqueue(
        JOB_MONTHLY_SUMMARY,
        { month },
        { jobId: `monthly-summary-${month}` },
      );
    } else {
      await this.executeRun();
    }
  }

  /** One replica per month; without REDIS_URL this stays per-process. */
  private async acquireRunLock(month: string) {
    if (!this.redis) return true;
    return this.redis.acquireLock(`monthly-summary:${month}`, 25 * 60 * 60 * 1000);
  }

  async run() {
    if (this.jobs) {
      return this.jobs.enqueueAndWait<Record<string, never>, { parents: number }>(
        JOB_MONTHLY_SUMMARY,
        {},
      );
    }
    return this.executeRun();
  }

  async executeRun() {
    const parent = alias(users, 'parent_user');
    const student = alias(users, 'student_user');
    const rows = await db
      .select({
        parentId: parent.id,
        parentName: parent.name,
        parentEmail: parent.email,
        parentPhone: parent.phoneNumber,
        studentId: student.id,
        studentName: student.name,
      })
      .from(parentStudents)
      .innerJoin(parent, eq(parentStudents.parentId, parent.id))
      .innerJoin(student, eq(parentStudents.studentId, student.id))
      .where(
        and(
          eq(parent.isActive, true),
          isNull(parent.deletedAt),
          isNull(student.deletedAt),
          isNull(parentStudents.deletedAt),
        ),
      );

    const byParent = new Map<string, typeof rows>();
    for (const row of rows) {
      const list = byParent.get(row.parentId) ?? [];
      list.push(row);
      byParent.set(row.parentId, list);
    }

    let sent = 0;
    for (const children of byParent.values()) {
      const first = children[0];
      const parts: string[] = [];
      const reports: Array<{ parentId: string; studentId: string; message: string }> = [];
      for (const child of children) {
        try {
          const groups = await this.students.myGroups(child.studentId);
          const avg = groups.length
            ? Math.round(groups.reduce((sum, g) => sum + g.progress, 0) / groups.length)
            : 0;
          const summary = `ملخص امتياز الشهري — ${child.studentName}: ${avg}%`;
          parts.push(`${child.studentName}: ${avg}%`);
          reports.push({ parentId: child.parentId, studentId: child.studentId, message: summary });
        } catch (e) {
          this.logger.error({ err: e }, 'monthly summary progress failed');
        }
      }
      if (!parts.length) continue;
      const message = `ملخص امتياز الشهري — ${parts.join(' · ')}`;
      try {
        await db.insert(parentReports).values(reports);
      } catch (e) {
        this.logger.error({ err: e }, 'monthly report save failed');
      }
      await Promise.all([
        this.notifications.sendInApp(first.parentId, message, 'PARENT'),
        this.notifications.sendEmail(
          first.parentEmail,
          'ملخص امتياز الشهري',
          message,
          'PARENT',
        ),
        first.parentPhone
          ? this.notifications.sendWhatsApp(first.parentPhone, message, 'PARENT')
          : undefined,
      ]);
      sent += 1;
    }
    return { parents: sent };
  }
}

import { Injectable, BadRequestException, ConflictException, ForbiddenException, NotFoundException, Optional, UnauthorizedException, type OnApplicationBootstrap } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { makeSignature } from 'better-auth/crypto';
import { and, asc, eq, gt, ilike, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { db } from '../../db';
import { auth } from '../../auth/auth';
import { auditLogs, categories, courses, grades, groupStudents, groups, parentStudents, sessions, teacherClaimTokens, teacherGrades, users } from '../../db/schema';
import * as schema from '../../db/schema';
import { normalizePhone, isValidPhoneForCountry } from '../../lib/phone';
import { gradeCountryFor, isCountryCode } from '../../../shared/countries';
import { buildSyntheticEmail, isSyntheticEmail } from '../../lib/synthetic-email';
import { joinGroupByCode, genJoinCode, generateUniqueMonitoringCode } from '../../lib/group-join';
import { NotificationsService } from '../notifications/notifications.service';
import { StorageService } from '../storage/storage.service';
import { ParentService } from '../parent/parent.service';
import { UsageService } from '../analytics/usage.service';
import { serializeCategory, serializeCourse, serializeGrade, serializeGroup, serializeMe, serializeUser } from '../../lib/serializers';
import { seedTaxonomy } from '../../db/seed-taxonomy';
import { sessionRevocationStore } from '../../auth/session-revocation';
import { RedisService } from '../redis/redis.service';
import { CACHE_KEYS, CACHE_TTL_SEC, invalidatePublicTeacherCaches } from '../redis/cache-keys';
import type { CategoryItem, GradeItem, ImpersonationInfo } from '../../../shared/api';

export { genJoinCode };

@Injectable()
export class OnboardingService implements OnApplicationBootstrap {
  constructor(
    private readonly notifications: NotificationsService,
    private readonly storage: StorageService,
    private readonly parents: ParentService,
    private readonly usage: UsageService,
    @Optional() private readonly redis?: RedisService,
  ) {}

  async onApplicationBootstrap() {
    await seedTaxonomy(db);
  }

  async checkAvailability(dto: {
    email?: string;
    phoneNumber?: string;
    country?: schema.Country;
  }): Promise<{
    available: boolean;
    field?: 'email' | 'phoneNumber';
    reason?: string;
  }> {
    if (dto.email !== undefined && dto.email.trim() !== '') {
      const email = dto.email.trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return {
          available: false,
          field: 'email',
          reason: 'Invalid email address',
        };
      }
      const [taken] = await db
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.email, email), isNull(users.deletedAt)))
        .limit(1);
      if (taken) {
        return {
          available: false,
          field: 'email',
          reason: 'Email is already registered',
        };
      }
    }

    if (dto.phoneNumber !== undefined && dto.phoneNumber.trim() !== '') {
      const country = dto.country ?? 'OM';
      const normalized = normalizePhone(dto.phoneNumber.trim(), country);
      if (!isValidPhoneForCountry(normalized, country)) {
        return {
          available: false,
          field: 'phoneNumber',
          reason: 'Invalid phone number for selected country',
        };
      }
      const syntheticEmail = buildSyntheticEmail(normalized);
      const [taken] = await db
        .select({ id: users.id })
        .from(users)
        .where(
          and(
            isNull(users.deletedAt),
            or(
              eq(users.phoneNumber, normalized),
              eq(users.email, syntheticEmail),
            ),
          ),
        )
        .limit(1);
      if (taken) {
        return {
          available: false,
          field: 'phoneNumber',
          reason: 'Phone number is already registered',
        };
      }
    }

    return { available: true };
  }

  /** Adds the given student to a group identified by its join code. */
  async joinByCode(studentId: string, joinCode: string, entryCode?: string) {
    const { group, course, enrolled } = await joinGroupByCode(
      studentId,
      joinCode,
      entryCode,
    );
    if (enrolled) await this.notifyEnrolled(studentId, group);
    return { group: serializeGroup(group), course: serializeCourse(course) };
  }

  /** One welcome note per new enrollment; failure never blocks the join. */
  private async notifyEnrolled(studentId: string, groupRow: typeof groups.$inferSelect) {
    const [student] = await db.select().from(users).where(eq(users.id, studentId));
    const message = `تم تسجيلك في «${groupRow.name}» بنجاح 🎉`;
    await this.notifications.sendWhatsApp(student?.phoneNumber ?? '', message, 'TEACHER');
    await this.notifications.sendInApp(studentId, message, 'TEACHER');
    if (student) {
      const parents = await db
        .select({ id: parentStudents.parentId })
        .from(parentStudents)
        .where(
          and(
            eq(parentStudents.studentId, studentId),
            isNull(parentStudents.deletedAt),
          ),
        );
      await Promise.all(
        parents.map((p) =>
          this.notifications.sendInApp(p.id, `تم تسجيل ${student.name} في «${groupRow.name}»`, 'PARENT'),
        ),
      );
    }
  }

  /** Free-text subject from signup/profile forms normalizes into the shared taxonomy (case-insensitive ensure). */
  async ensureCategory(name?: string) {
    const trimmed = name?.trim();
    if (!trimmed) throw new BadRequestException('subject is required');
    const [existing] = await db
      .select()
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
      .values({ name: trimmed, nameAr: trimmed, nameEn: trimmed })
      .returning();
    await this.redis?.del(CACHE_KEYS.categories);
    return created;
  }

  /** Free-text grade from signup/profile forms normalizes into country-scoped grades. */
  async ensureGrade(
    name: string,
    country: schema.Country = 'OM',
    txOrDb: Pick<typeof db, 'select' | 'insert'> = db,
  ) {
    const trimmed = name.trim();
    if (!trimmed) throw new BadRequestException('grade name is required');
    const [existing] = await txOrDb
      .select()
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
    const [created] = await txOrDb
      .insert(grades)
      .values({
        country,
        name: trimmed,
        nameAr: trimmed,
        nameEn: trimmed,
        displayOrder: 99,
      })
      .returning();
    await this.redis?.del(...CACHE_KEYS.allGradeKeys);
    return created;
  }

  async syncTeacherGrades(
    teacherId: string,
    country: schema.Country,
    gradeIds?: string[],
    customGrades?: string[],
  ) {
    await db.transaction(async (tx) => {
      const resolvedIds = new Set<string>();
      if (gradeIds?.length) {
        const validRows = await tx
          .select({ id: grades.id })
          .from(grades)
          .where(inArray(grades.id, gradeIds));
        for (const row of validRows) {
          resolvedIds.add(row.id);
        }
      }
      if (customGrades?.length) {
        for (const custom of customGrades) {
          if (custom.trim()) {
            const grade = await this.ensureGrade(custom, country, tx);
            resolvedIds.add(grade.id);
          }
        }
      }
      await tx.delete(teacherGrades).where(eq(teacherGrades.teacherId, teacherId));
      if (resolvedIds.size > 0) {
        await tx
          .insert(teacherGrades)
          .values([...resolvedIds].map((gradeId) => ({ teacherId, gradeId })))
          .onConflictDoNothing();
      }
    });
  }

  async getTeacherGrades(teacherId: string) {
    const rows = await db
      .select({ grade: grades })
      .from(teacherGrades)
      .innerJoin(grades, eq(teacherGrades.gradeId, grades.id))
      .where(eq(teacherGrades.teacherId, teacherId))
      .orderBy(asc(grades.displayOrder), asc(grades.nameEn));
    return rows.map((r) => serializeGrade(r.grade));
  }

  async createStudent(dto: {
    name: string;
    password: string;
    phoneNumber: string;
    country?: schema.Country;
    email?: string;
    gradeId?: string;
    signupSource?: string;
    signupMedium?: string;
    signupCampaign?: string;
    signupLandingPage?: string;
    signupReferrer?: string;
  }) {
    const country = dto.country ?? 'OM';
    const email = dto.email?.trim()
      ? dto.email.trim().toLowerCase()
      : buildSyntheticEmail(dto.phoneNumber);
    const monitoringCode = await generateUniqueMonitoringCode();
    const data = await auth.api.signUpEmail({
      body: {
        name: dto.name,
        email,
        password: dto.password,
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
      .set({
        monitoringCode,
        signupSource: dto.signupSource?.trim() || null,
        signupMedium: dto.signupMedium?.trim() || null,
        signupCampaign: dto.signupCampaign?.trim() || null,
        signupLandingPage: dto.signupLandingPage?.trim() || null,
        signupReferrer: dto.signupReferrer?.trim() || null,
      })
      .where(eq(users.id, data.response.user.id));
    const [user] = await db.select().from(users).where(eq(users.id, data.response.user.id));
    await this.usage.track({
      userId: user.id,
      role: 'STUDENT',
      event: 'user.signup',
      metadata: {
        country,
        ...(dto.signupSource ? { utmSource: dto.signupSource } : {}),
        ...(dto.signupLandingPage ? { landingPage: dto.signupLandingPage } : {}),
      },
    });
    return serializeUser(user);
  }

  async createParent(dto: {
    name: string;
    email?: string;
    password: string;
    phoneNumber: string;
    country?: schema.Country;
    monitoringCode?: string;
    studentPhone?: string;
    signupSource?: string;
    signupMedium?: string;
    signupCampaign?: string;
    signupLandingPage?: string;
    signupReferrer?: string;
  }) {
    const country = dto.country ?? 'OM';
    if (dto.monitoringCode) await this.parents.resolveStudentByCode(dto.monitoringCode);
    const email = dto.email?.trim()
      ? dto.email.trim().toLowerCase()
      : buildSyntheticEmail(dto.phoneNumber);
    const data = await auth.api.signUpEmail({
      body: {
        name: dto.name,
        email,
        password: dto.password,
        role: 'PARENT',
        country,
        phoneNumber: dto.phoneNumber,
      },
      returnHeaders: true,
    });
    const parentId = data.response.user.id;
    if (
      dto.signupSource ||
      dto.signupMedium ||
      dto.signupCampaign ||
      dto.signupLandingPage ||
      dto.signupReferrer
    ) {
      await db
        .update(users)
        .set({
          signupSource: dto.signupSource?.trim() || null,
          signupMedium: dto.signupMedium?.trim() || null,
          signupCampaign: dto.signupCampaign?.trim() || null,
          signupLandingPage: dto.signupLandingPage?.trim() || null,
          signupReferrer: dto.signupReferrer?.trim() || null,
        })
        .where(eq(users.id, parentId));
    }
    if (dto.monitoringCode) {
      await this.parents.linkByCode(parentId, dto.monitoringCode);
    } else if (dto.studentPhone?.trim()) {
      const raw = dto.studentPhone.trim();
      const normalized = normalizePhone(raw, country);
      const fallbackNormalized = normalizePhone(raw);
      const [student] = await db
        .select({ id: users.id })
        .from(users)
        .where(
          and(
            eq(users.role, 'STUDENT'),
            eq(users.isActive, true),
            isNull(users.deletedAt),
            or(
              eq(users.phoneNumber, normalized),
              eq(users.phoneNumber, fallbackNormalized),
              eq(users.monitoringCode, raw.toUpperCase()),
            ),
          ),
        )
        .limit(1);
      if (student) {
        await db
          .insert(parentStudents)
          .values({ parentId, studentId: student.id })
          .onConflictDoUpdate({
            target: [parentStudents.parentId, parentStudents.studentId],
            set: { deletedAt: null },
          });
      }
    }
    const [user] = await db.select().from(users).where(eq(users.id, parentId));
    await this.usage.track({ userId: user.id, role: 'PARENT', event: 'user.signup', metadata: { country } });
    return serializeUser(user);
  }

  async createTeacher(dto: {
    name: string;
    email?: string;
    password: string;
    phoneNumber: string;
    country?: schema.Country;
    courseFocus?: 'ACADEMIC' | 'GENERAL';
    gradeIds?: string[];
    customGrades?: string[];
    subject?: string;
    signupSource?: string;
    signupMedium?: string;
    signupCampaign?: string;
    signupLandingPage?: string;
    signupReferrer?: string;
  }) {
    const country = dto.country ?? 'OM';
    const courseFocus = dto.courseFocus ?? 'ACADEMIC';
    const subjectCategoryId = dto.subject?.trim()
      ? (await this.ensureCategory(dto.subject)).id
      : undefined;
    const email = dto.email?.trim()
      ? dto.email.trim().toLowerCase()
      : buildSyntheticEmail(dto.phoneNumber);
    const data = await auth.api.signUpEmail({
      body: {
        name: dto.name,
        email,
        password: dto.password,
        role: 'TEACHER',
        country,
        courseFocus,
        phoneNumber: dto.phoneNumber,
        subjectCategoryId,
      },
      returnHeaders: true,
    });
    const userId = data.response.user.id;
    await db
      .update(users)
      .set({
        courseFocus,
        ...(subjectCategoryId ? { subjectCategoryId } : {}),
        signupSource: dto.signupSource?.trim() || null,
        signupMedium: dto.signupMedium?.trim() || null,
        signupCampaign: dto.signupCampaign?.trim() || null,
        signupLandingPage: dto.signupLandingPage?.trim() || null,
        signupReferrer: dto.signupReferrer?.trim() || null,
      })
      .where(eq(users.id, userId));
    if (dto.gradeIds?.length || dto.customGrades?.length) {
      await this.syncTeacherGrades(userId, gradeCountryFor(country), dto.gradeIds, dto.customGrades);
    }
    const [user] = await db.select().from(users).where(eq(users.id, userId));
    const taughtGrades = await this.getTeacherGrades(userId);
    await this.usage.track({
      userId: user.id,
      role: 'TEACHER',
      event: 'user.signup',
      metadata: {
        country,
        courseFocus,
        ...(dto.signupSource ? { utmSource: dto.signupSource } : {}),
        ...(dto.signupLandingPage ? { landingPage: dto.signupLandingPage } : {}),
      },
    });
    return serializeUser(user, taughtGrades);
  }

  async changePassword(
    userId: string,
    dto: { currentPassword: string; newPassword: string },
    headers: Headers,
  ) {
    const res = await auth.api.changePassword({
      body: {
        currentPassword: dto.currentPassword,
        newPassword: dto.newPassword,
        revokeOtherSessions: true,
      },
      headers,
      returnHeaders: true,
    });
    await db.delete(sessions).where(eq(sessions.impersonatedBy, userId));
    await db
      .update(users)
      .set({ mustChangePassword: false })
      .where(eq(users.id, userId));
    await sessionRevocationStore.markBypass(userId);
    return { ok: true, headers: res.headers };
  }

  async listCategories(): Promise<CategoryItem[]> {
    const cached = await this.redis?.getJson<CategoryItem[]>(CACHE_KEYS.categories);
    if (cached) return cached;
    const rows = await db.select().from(categories).orderBy(asc(categories.name));
    const serialized = rows.map(serializeCategory);
    await this.redis?.setJson(CACHE_KEYS.categories, serialized, CACHE_TTL_SEC.taxonomy);
    return serialized;
  }

  async listGrades(country?: string): Promise<GradeItem[]> {
    const validCountry = country && isCountryCode(country) ? gradeCountryFor(country) : undefined;
    const cacheKey = CACHE_KEYS.grades(validCountry);
    const cached = await this.redis?.getJson<GradeItem[]>(cacheKey);
    if (cached) return cached;
    const rows = validCountry
      ? await db
          .select()
          .from(grades)
          .where(eq(grades.country, validCountry))
          .orderBy(asc(grades.displayOrder), asc(grades.nameEn))
      : await db
          .select()
          .from(grades)
          .orderBy(asc(grades.country), asc(grades.displayOrder), asc(grades.nameEn));
    const serialized = rows.map(serializeGrade);
    await this.redis?.setJson(cacheKey, serialized, CACHE_TTL_SEC.taxonomy);
    return serialized;
  }

  async updateMe(
    userId: string,
    dto: Partial<{
      name: string;
      googleCalendarEmail: string | null;
      phoneNumber: string;
      country: schema.Country;
      courseFocus: 'ACADEMIC' | 'GENERAL';
      gradeIds: string[];
      customGrades: string[];
      subject: string;
      onboardingCompleted: boolean;
      dateOfBirth: string | null;
      gradeId: string | null;
      image: string | null;
      landingSlug: string;
      landingBio: string;
      landingVideoUrl: string | null;
      landingBanner: string | null;
      landingTheme: schema.TeacherTheme;
      landingPublished: boolean;
    }>,
  ) {
    const [user] = await db.select().from(users).where(eq(users.id, userId));
    if (!user) throw new NotFoundException('User not found');
    const allowed: Partial<typeof schema.users.$inferInsert> = {};
    const targetCountry = dto.country ?? user.country;
    if (dto.country !== undefined) {
      allowed.country = dto.country;
    }
    if (dto.courseFocus !== undefined) {
      allowed.courseFocus = dto.courseFocus;
    }
    if (dto.onboardingCompleted !== undefined) {
      allowed.onboardingCompletedAt = dto.onboardingCompleted ? new Date() : null;
    }
    if (dto.name !== undefined && dto.name.trim()) allowed.name = dto.name.trim();
    if (dto.googleCalendarEmail !== undefined) {
      if (user.role !== 'TEACHER') {
        throw new BadRequestException('googleCalendarEmail is only available to teachers');
      }
      const normalizedCalendarEmail = dto.googleCalendarEmail?.trim().toLowerCase() || null;
      if (
        normalizedCalendarEmail &&
        (isSyntheticEmail(normalizedCalendarEmail) ||
          normalizedCalendarEmail.endsWith('@phone.emtiaz.om'))
      ) {
        throw new BadRequestException('Must be a valid email');
      }
      allowed.googleCalendarEmail = normalizedCalendarEmail;
    }
    if (dto.phoneNumber !== undefined) {
      const raw = dto.phoneNumber.trim();
      if (!raw) {
        if (user.role !== 'ADMIN') {
          throw new BadRequestException('Phone number cannot be cleared');
        }
        allowed.phoneNumber = null;
      } else {
        const normalized = normalizePhone(raw, targetCountry);
        if (!isValidPhoneForCountry(normalized, targetCountry)) {
          throw new BadRequestException('Invalid phone number for country');
        }
        allowed.phoneNumber = normalized;
        if (isSyntheticEmail(user.email)) {
          allowed.email = buildSyntheticEmail(normalized);
        }
      }
    } else if (dto.country !== undefined && user.phoneNumber) {
      if (!isValidPhoneForCountry(user.phoneNumber, dto.country)) {
        throw new BadRequestException('Current phone number is not valid for the new country');
      }
    }
    if (dto.subject !== undefined && dto.subject.trim()) {
      allowed.subjectCategoryId = (await this.ensureCategory(dto.subject)).id;
    }
    if (dto.gradeIds !== undefined || dto.customGrades !== undefined) {
      await this.syncTeacherGrades(userId, gradeCountryFor(targetCountry), dto.gradeIds, dto.customGrades);
    }
    if (dto.dateOfBirth !== undefined) allowed.dateOfBirth = dto.dateOfBirth?.trim() || null;
    if (dto.gradeId !== undefined) allowed.gradeId = dto.gradeId;
    if (dto.image !== undefined) {
      const image = dto.image?.trim() || null;
      if (image && !image.startsWith(`avatars/${userId}/`)) {
        throw new BadRequestException('image must be your own uploaded avatar');
      }
      allowed.image = image;
    }
    if (
      (dto.landingSlug !== undefined ||
        dto.landingBio !== undefined ||
        dto.landingVideoUrl !== undefined ||
        dto.landingBanner !== undefined ||
        dto.landingTheme !== undefined ||
        dto.landingPublished !== undefined) &&
      user.role !== 'TEACHER'
    ) {
      throw new BadRequestException('landing pages are only available to teachers');
    }
    if (dto.landingSlug !== undefined) {
      const slug = dto.landingSlug.trim().toLowerCase() || null;
      if (slug) {
        const [taken] = await db
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.landingSlug, slug), ne(users.id, userId), isNull(users.deletedAt)))
          .limit(1);
        if (taken) throw new ConflictException('Landing link already taken');
      }
      allowed.landingSlug = slug;
    }
    if (dto.landingBio !== undefined) allowed.landingBio = dto.landingBio.trim() || null;
    if (dto.landingVideoUrl !== undefined) {
      allowed.landingVideoUrl = dto.landingVideoUrl?.trim() || null;
    }
    if (dto.landingBanner !== undefined) {
      const banner = dto.landingBanner?.trim() || null;
      if (banner && !banner.startsWith(`banners/${userId}/`)) {
        throw new BadRequestException('banner must be your own uploaded image');
      }
      allowed.landingBanner = banner;
    }
    if (dto.landingTheme !== undefined) allowed.landingTheme = dto.landingTheme;
    if (dto.landingPublished !== undefined) allowed.landingPublished = dto.landingPublished;
    if (!Object.keys(allowed).length) {
      const taughtGrades = user.role === 'TEACHER' ? await this.getTeacherGrades(userId) : undefined;
      return serializeUser(user, taughtGrades);
    }
    const [updated] = await db
      .update(users)
      .set(allowed)
      .where(eq(users.id, userId))
      .returning()
      .catch((e) => {
        if (e?.code === '23505') throw new ConflictException('Landing link already taken');
        throw e;
      });
    const oldImage = user.image;
    if (
      allowed.image !== undefined &&
      oldImage &&
      oldImage.startsWith(`avatars/${userId}/`) &&
      oldImage !== updated.image
    ) {
      await this.storage.deleteObject(oldImage);
    }
    const oldBanner = user.landingBanner;
    if (
      allowed.landingBanner !== undefined &&
      oldBanner &&
      oldBanner.startsWith(`banners/${userId}/`) &&
      oldBanner !== updated.landingBanner
    ) {
      await this.storage.deleteObject(oldBanner);
    }
    const taughtGrades = updated.role === 'TEACHER' ? await this.getTeacherGrades(userId) : undefined;
    await sessionRevocationStore.markBypass(userId);
    if (updated.role === 'TEACHER') {
      await invalidatePublicTeacherCaches(this.redis, user.landingSlug, updated.landingSlug);
    }
    if (!user.onboardingCompletedAt && updated.onboardingCompletedAt) {
      await this.usage.track({ userId: updated.id, role: updated.role, event: 'onboarding.completed' });
    }
    return serializeUser(updated, taughtGrades);
  }

  async me(userId: string, impersonation: ImpersonationInfo | null = null) {
    const [user] = await db.select().from(users).where(eq(users.id, userId));
    if (!user) throw new NotFoundException('User not found');
    const [taughtGrades, avatar, banner] = await Promise.all([
      user.role === 'TEACHER' ? this.getTeacherGrades(userId) : Promise.resolve([]),
      this.presignAvatarKey(user.image),
      this.presignBannerKey(user.landingBanner),
    ]);
    return serializeMe(user, avatar, banner, taughtGrades, impersonation);
  }

  async markChangelogSeen(userId: string, lastSeenChangelogId: string) {
    await db
      .update(users)
      .set({ lastSeenChangelogId: lastSeenChangelogId.trim(), updatedAt: new Date() })
      .where(eq(users.id, userId));
    return { ok: true as const, lastSeenChangelogId: lastSeenChangelogId.trim() };
  }

  async completeProfile(
    userId: string,
    dto: {
      role: 'TEACHER' | 'STUDENT' | 'PARENT';
      country: schema.Country;
      phoneNumber: string;
      gradeId?: string;
      courseFocus?: 'ACADEMIC' | 'GENERAL';
      subject?: string | null;
      gradeIds?: string[];
      customGrades?: string[];
      monitoringCode?: string;
      signupSource?: string;
      signupMedium?: string;
      signupCampaign?: string;
      signupLandingPage?: string;
      signupReferrer?: string;
    },
  ) {
    const [user] = await db.select().from(users).where(eq(users.id, userId));
    if (!user) throw new NotFoundException('User not found');
    if (user.phoneNumber) {
      throw new ForbiddenException('Profile is already completed and role is locked');
    }

    const normalized = normalizePhone(dto.phoneNumber, dto.country);
    if (!isValidPhoneForCountry(normalized, dto.country)) {
      throw new BadRequestException('Invalid phone number for selected country');
    }

    const [taken] = await db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.phoneNumber, normalized), ne(users.id, userId)))
      .limit(1);
    if (taken) throw new ConflictException('Phone number already registered');

    if (dto.role === 'PARENT' && dto.monitoringCode?.trim()) {
      await this.parents.resolveStudentByCode(dto.monitoringCode);
    }

    const patch: Record<string, unknown> = {
      role: dto.role,
      country: dto.country,
      phoneNumber: normalized,
      onboardingCompletedAt: new Date(),
      ...(dto.signupSource ? { signupSource: dto.signupSource.trim() } : {}),
      ...(dto.signupMedium ? { signupMedium: dto.signupMedium.trim() } : {}),
      ...(dto.signupCampaign ? { signupCampaign: dto.signupCampaign.trim() } : {}),
      ...(dto.signupLandingPage ? { signupLandingPage: dto.signupLandingPage.trim() } : {}),
      ...(dto.signupReferrer ? { signupReferrer: dto.signupReferrer.trim() } : {}),
    };

    if (dto.role === 'TEACHER') {
      patch.courseFocus = dto.courseFocus ?? 'ACADEMIC';
      if (dto.subject?.trim()) {
        patch.subjectCategoryId = (await this.ensureCategory(dto.subject)).id;
      }
    } else if (dto.role === 'STUDENT') {
      if (dto.gradeId) patch.gradeId = dto.gradeId;
      if (!user.monitoringCode) patch.monitoringCode = await generateUniqueMonitoringCode();
    }

    const [updated] = await db
      .update(users)
      .set(patch)
      .where(eq(users.id, userId))
      .returning();

    if (dto.role === 'TEACHER' && (dto.gradeIds?.length || dto.customGrades?.length)) {
      await this.syncTeacherGrades(userId, gradeCountryFor(dto.country), dto.gradeIds, dto.customGrades);
    }
    if (dto.role === 'PARENT' && dto.monitoringCode?.trim()) {
      await this.parents.linkByCode(userId, dto.monitoringCode);
    }

    await this.usage.track({
      userId,
      role: dto.role,
      event: 'user.signup',
      metadata: { country: dto.country, provider: 'google' },
    });
    await this.usage.track({
      userId,
      role: dto.role,
      event: 'onboarding.completed',
      metadata: { provider: 'google' },
    });

    await sessionRevocationStore.markBypass(userId);
    const taughtGrades = dto.role === 'TEACHER' ? await this.getTeacherGrades(userId) : undefined;
    return serializeUser(updated, taughtGrades);
  }

  /** Atomically consumes a 48h teacher claim token, sets mustChangePassword, and issues a Better Auth session cookie. */
  async claimAccount(
    rawToken: string,
    meta: { ipAddress?: string; userAgent?: string } = {},
  ) {
    const trimmed = rawToken.trim();
    if (!trimmed) {
      throw new UnauthorizedException('Invalid, expired, or already used claim token');
    }
    const tokenHash = createHash('sha256').update(trimmed, 'utf8').digest('hex');

    const updatedUser = await db.transaction(async (tx) => {
      const [consumed] = await tx
        .update(teacherClaimTokens)
        .set({ usedAt: sql`now()` })
        .where(
          and(
            eq(teacherClaimTokens.tokenHash, tokenHash),
            isNull(teacherClaimTokens.usedAt),
            gt(teacherClaimTokens.expiresAt, sql`now()`),
          ),
        )
        .returning();

      if (!consumed) {
        throw new UnauthorizedException('Invalid, expired, or already used claim token');
      }

      const [user] = await tx
        .select()
        .from(users)
        .where(and(eq(users.id, consumed.userId), isNull(users.deletedAt)))
        .limit(1);

      if (!user) {
        throw new UnauthorizedException('Account not found');
      }
      if (!user.isActive) {
        throw new ForbiddenException('Account suspended');
      }

      const [updated] = await tx
        .update(users)
        .set({ mustChangePassword: true, updatedAt: new Date() })
        .where(eq(users.id, user.id))
        .returning();

      return updated;
    });

    await sessionRevocationStore.markBypass(updatedUser.id);

    const authCtx = await auth.$context;
    const session = await authCtx.internalAdapter.createSession(updatedUser.id, false, {
      ipAddress: meta.ipAddress ?? '',
      userAgent: meta.userAgent ?? '',
    });
    const signature = await makeSignature(session.token, authCtx.secret);
    const signedToken = `${session.token}.${signature}`;
    const attrs = authCtx.authCookies.sessionToken.attributes;

    await db
      .insert(auditLogs)
      .values({
        actorId: updatedUser.id,
        action: 'auth.claim_account',
        targetType: 'user',
        targetId: updatedUser.id,
        endpoint: '/api/onboarding/claim-account',
        responseType: 'success',
        metadata: {
          httpStatus: 200,
          ip: meta.ipAddress ?? null,
          userAgent: meta.userAgent ?? null,
        },
      })
      .catch(() => {});

    const taughtGrades =
      updatedUser.role === 'TEACHER'
        ? await this.getTeacherGrades(updatedUser.id)
        : undefined;

    return {
      user: serializeUser(updatedUser, taughtGrades),
      cookie: {
        name: authCtx.authCookies.sessionToken.name,
        value: signedToken,
        sessionDataName: authCtx.authCookies.sessionData.name,
        options: {
          httpOnly: attrs.httpOnly,
          secure: attrs.secure,
          sameSite: (attrs.sameSite?.toLowerCase() ?? 'lax') as 'lax' | 'strict' | 'none',
          path: attrs.path,
          domain: attrs.domain,
          maxAge: (attrs.maxAge ?? authCtx.sessionConfig.expiresIn) * 1000,
        },
      },
    };
  }

  private async presignBannerKey(landingBanner: string | null): Promise<string | null> {
    if (!landingBanner) return null;
    try {
      return await this.storage.presignedGet(landingBanner);
    } catch {
      return null;
    }
  }

  private async presignAvatarKey(image: string | null): Promise<string | null> {
    if (!image) return null;
    if (/^https?:\/\//i.test(image)) return image;
    try {
      return await this.storage.presignedGet(image);
    } catch {
      return null;
    }
  }

  /** Signed URL for the caller's public banner, or null when unset/unconfigured. */
  async bannerUrl(userId: string): Promise<string | null> {
    const [user] = await db
      .select({ landingBanner: users.landingBanner })
      .from(users)
      .where(eq(users.id, userId));
    return this.presignBannerKey(user?.landingBanner ?? null);
  }

  /** Signed URL for the caller's avatar, or null when unset/unconfigured. */
  async avatarUrl(userId: string): Promise<string | null> {
    const [user] = await db
      .select({ image: users.image })
      .from(users)
      .where(eq(users.id, userId));
    return this.presignAvatarKey(user?.image ?? null);
  }
}

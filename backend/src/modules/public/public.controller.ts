import { Body, Controller, Get, Headers, HttpCode, HttpStatus, NotFoundException, Optional, Param, Post, Query, Res } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { z } from 'zod';
import { and, asc, count, eq, ilike, inArray, isNull, isNotNull, type SQL } from 'drizzle-orm';
import { Public } from '../../auth/public.decorator';
import { db } from '../../db';
import { StorageService } from '../storage/storage.service';
import { NotificationSettingsService } from '../notifications/notification-settings.service';
import { ReviewsService } from '../reviews/reviews.service';
import { UsageService } from '../analytics/usage.service';
import { RedisService } from '../redis/redis.service';
import { CACHE_KEYS, CACHE_TTL_SEC } from '../redis/cache-keys';
import { AppConfig, config as defaultConfig } from '../../config/env';
import { isSyntheticEmail } from '../../lib/synthetic-email';
import { parsePagination, setPaginationHeaders } from '../../lib/pagination';
import { LandingVisitDto, ZodBodyPipe } from '../../lib/schemas';
import { countryCurrency } from '../../lib/phone';
import { categories, courses, grades, lessons, modules, plans, users } from '../../db/schema';
import type { CourseCatalogue, PublicPlan, PublicPlansResponse, PublicTeacherPage, TeacherSummary } from '../../../shared/api';
import {
  serializePublicCourseCard,
  serializePublicCourseDetail,
  serializePublicPlan,
  serializePublicSupport,
  serializePublicTeacher,
  serializeTeacherSummary,
} from '../../lib/serializers';

@Controller()
export class PublicController {
  constructor(
    private readonly storage: StorageService,
    private readonly settings: NotificationSettingsService,
    private readonly reviews: ReviewsService,
    private readonly usage: UsageService,
    private readonly config: AppConfig = defaultConfig,
    @Optional() private readonly redis?: RedisService,
  ) {}

  private async publishedTeacher(slug: string) {
    const [teacher] = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        phoneNumber: users.phoneNumber,
        bio: users.landingBio,
        introVideoUrl: users.landingVideoUrl,
        subject: categories.name,
        image: users.image,
        theme: users.landingTheme,
        banner: users.landingBanner,
        isTopTeacher: users.isTopTeacher,
      })
      .from(users)
      .leftJoin(categories, eq(users.subjectCategoryId, categories.id))
      .where(
        and(
          eq(users.landingSlug, slug.trim().toLowerCase()),
          eq(users.landingPublished, true),
          eq(users.role, 'TEACHER'),
          eq(users.isActive, true),
          isNull(users.deletedAt),
        ),
      )
      .limit(1);
    if (!teacher) throw new NotFoundException('Teacher page not found');
    return teacher;
  }

  private async signed(key: string | null): Promise<string | null> {
    if (!key) return null;
    if (/^https?:\/\//i.test(key)) return key;
    try {
      return await this.storage.presignedGet(key);
    } catch {
      return null;
    }
  }

  private async publicTeacherFromRow(
    slug: string,
    teacher: Awaited<ReturnType<PublicController['publishedTeacher']>>,
    rating?: { ratingAverage: number | null; ratingCount: number },
  ) {
    const { id, image, banner, email, ...rest } = teacher;
    return serializePublicTeacher({
      ...rest,
      id,
      isTopTeacher: teacher.isTopTeacher,
      email: isSyntheticEmail(email) ? null : email,
      avatarUrl: image ? `/api/public/teachers/${slug}/avatar` : null,
      bannerUrl: await this.signed(banner),
      ratingAverage: rating?.ratingAverage ?? null,
      ratingCount: rating?.ratingCount ?? 0,
    });
  }

  private supportFromSettings(settings: Awaited<ReturnType<NotificationSettingsService['get']>>) {
    return serializePublicSupport({
      email: settings.supportEmail,
      phone: settings.supportPhone,
      whatsapp: settings.supportWhatsapp,
    });
  }

  private async support() {
    const settings = await this.settings.get();
    return this.supportFromSettings(settings);
  }

  @Public()
  @Get('api/public/support')
  async publicSupport() {
    const s = await this.support();
    return {
      ...s,
      supportWhatsapp: s.whatsapp,
    };
  }

  @Public()
  @Get('api/public/site')
  async site() {
    const settings = await this.settings.get();
    return {
      branding: {
        primaryColor: settings.primaryColor,
        secondaryColor: settings.secondaryColor,
        logoUrl: settings.logoUrl,
      },
      support: this.supportFromSettings(settings),
    };
  }

  @Public()
  @Get('api/public/plans')
  async listPublicPlans(@Headers('cf-ipcountry') countryHeader?: string | string[]): Promise<PublicPlansResponse> {
    const [settings, cachedPlans] = await Promise.all([
      this.settings.get(),
      this.redis?.getJson<PublicPlan[]>(CACHE_KEYS.publicPlans) ?? Promise.resolve(null),
    ]);

    let publicPlans = cachedPlans;
    if (!publicPlans) {
      const rows = await db
        .select()
        .from(plans)
        .where(eq(plans.isPublic, true))
        .orderBy(asc(plans.displayOrder));
      publicPlans = rows.map(serializePublicPlan);
      await this.redis?.setJson(CACHE_KEYS.publicPlans, publicPlans, CACHE_TTL_SEC.plans);
    }

    const country = (Array.isArray(countryHeader) ? countryHeader[0] : countryHeader)?.trim().toUpperCase();
    const defaultCurrency = country ? countryCurrency(country) : undefined;

    return {
      plans: publicPlans,
      yearlyPlanDiscountEnabled: settings.yearlyPlanDiscountEnabled,
      supportWhatsapp: settings.supportWhatsapp,
      ...(defaultCurrency ? { defaultCurrency } : {}),
    };
  }

  @Public()
  @Get('api/public/top-teachers')
  async topTeachers(): Promise<TeacherSummary[]> {
    const rows = await db
      .select({
        id: users.id,
        name: users.name,
        landingSlug: users.landingSlug,
        image: users.image,
        subject: categories.name,
        landingBio: users.landingBio,
        isTopTeacher: users.isTopTeacher,
      })
      .from(users)
      .leftJoin(categories, eq(users.subjectCategoryId, categories.id))
      .where(
        and(
          eq(users.role, 'TEACHER'),
          eq(users.isTopTeacher, true),
          eq(users.landingPublished, true),
          eq(users.isActive, true),
          isNull(users.deletedAt),
        ),
      )
      .orderBy(asc(users.name));

    return rows.map((row) =>
      serializeTeacherSummary({
        ...row,
        image: row.image
          ? (row.image.startsWith('http') || row.image.startsWith('/')
              ? row.image
              : (row.landingSlug ? `/api/public/teachers/${row.landingSlug}/avatar` : row.image))
          : null,
      }),
    );
  }

  @Public()
  @Get('api/public/teachers/:slug/avatar')
  async avatar(@Param('slug') slug: string, @Res() res: Response) {
    const teacher = await this.publishedTeacher(slug);
    if (!teacher.image) throw new NotFoundException('No avatar');
    if (/^https?:\/\//i.test(teacher.image)) {
      res.redirect(302, teacher.image);
      return;
    }
    try {
      res.redirect(302, await this.storage.presignedGet(teacher.image));
    } catch {
      throw new NotFoundException('No avatar');
    }
  }

  @Public()
  @Get('api/public/teachers/:slug/banner')
  async banner(@Param('slug') slug: string, @Res() res: Response) {
    const teacher = await this.publishedTeacher(slug);
    if (!teacher.banner) throw new NotFoundException('No banner');
    try {
      res.redirect(302, await this.storage.presignedGet(teacher.banner));
    } catch {
      throw new NotFoundException('No banner');
    }
  }

  @Public()
  @Get('sitemap.xml')
  async sitemap(@Res() res: Response) {
    const cachedXml = await this.redis?.getString(CACHE_KEYS.sitemap);
    if (cachedXml) {
      res.type('application/xml').send(cachedXml);
      return;
    }

    const [teachers, publishedCourses] = await Promise.all([
      db
        .select({ slug: users.landingSlug })
        .from(users)
        .where(
          and(
            eq(users.role, 'TEACHER'),
            eq(users.landingPublished, true),
            eq(users.isActive, true),
            isNull(users.deletedAt),
          ),
        ),
      db
        .select({ courseId: courses.id, slug: users.landingSlug })
        .from(courses)
        .innerJoin(users, eq(courses.teacherId, users.id))
        .where(
          and(
            eq(courses.isPublished, true),
            isNull(courses.deletedAt),
            eq(users.role, 'TEACHER'),
            eq(users.landingPublished, true),
            eq(users.isActive, true),
            isNull(users.deletedAt),
          ),
        ),
    ]);
    const base = this.config.publicBaseUrl;
    const urls = [
      `${base}/`,
      `${base}/teachers`,
      `${base}/courses`,
      `${base}/privacy`,
      `${base}/terms`,
      `${base}/landing/`,
      `${base}/guides/oman-teachers-platform`,
      `${base}/guides/private-tutoring-management`,
      `${base}/guides/online-exams-platform`,
      `${base}/guides/parent-student-tracking`,
      `${base}/guides/google-classroom-alternative-oman`,
      `${base}/guides/lesson-booking-private-tutor`,
      `${base}/guides/egypt-teachers-platform`,
      `${base}/guides/thanaweya-amma-platform`,
      `${base}/guides/tutoring-center-management-egypt`,
      `${base}/guides/google-classroom-alternative-egypt`,
      ...teachers
        .filter((t): t is { slug: string } => !!t.slug)
        .map((t) => `${base}/t/${encodeURIComponent(t.slug)}`),
      ...publishedCourses
        .filter((c): c is { courseId: string; slug: string } => !!c.slug)
        .map((c) => `${base}/t/${encodeURIComponent(c.slug)}/courses/${encodeURIComponent(c.courseId)}`),
    ];
    const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
      .map((url) => `  <url><loc>${url.replace(/&/g, '&amp;')}</loc></url>`)
      .join('\n')}\n</urlset>\n`;
    await this.redis?.setString(CACHE_KEYS.sitemap, xml, CACHE_TTL_SEC.sitemap);
    res.type('application/xml').send(xml);
  }

  @Public()
  @Get('robots.txt')
  robots(@Res() res: Response) {
    const base = this.config.publicBaseUrl;
    res.type('text/plain').send(
      [
        'User-agent: *',
        'Allow: /',
        'Disallow: /api/',
        'Disallow: /admin/',
        '',
        'User-agent: GPTBot',
        'Allow: /',
        '',
        'User-agent: ClaudeBot',
        'Allow: /',
        '',
        'User-agent: PerplexityBot',
        'Allow: /',
        '',
        'User-agent: Google-Extended',
        'Allow: /',
        '',
        `Sitemap: ${base}/sitemap.xml`,
        '',
      ].join('\n'),
    );
  }

  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Get('api/public/courses')
  async catalogue(
    @Query()
    q: {
      search?: string;
      teacherId?: string;
      subjectId?: string;
      gradeId?: string;
      courseType?: string;
      semester?: string;
      page?: string;
      limit?: string;
    },
    @Res({ passthrough: true }) res?: Response,
  ): Promise<CourseCatalogue> {
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
    const { page, limit, offset } = parsePagination(q, 24, 100);
    const visible = [
      eq(courses.isPublished, true),
      isNull(courses.deletedAt),
      eq(users.role, 'TEACHER'),
      eq(users.landingPublished, true),
      isNotNull(users.landingSlug),
      eq(users.isActive, true),
      isNull(users.deletedAt),
    ];
    const filters: SQL[] = [...visible];
    const search = q.search?.trim().slice(0, 120);
    if (search) filters.push(ilike(courses.title, `%${search}%`));
    if (q.teacherId) filters.push(eq(users.id, q.teacherId));
    if (q.subjectId && uuid.test(q.subjectId)) filters.push(eq(users.subjectCategoryId, q.subjectId));
    if (q.gradeId && uuid.test(q.gradeId)) filters.push(eq(courses.gradeId, q.gradeId));
    if (q.courseType === 'ACADEMIC' || q.courseType === 'GENERAL') {
      filters.push(eq(courses.courseType, q.courseType));
    }
    if (q.semester) filters.push(eq(courses.semester, q.semester));

    const hasExtraFilters = filters.length > visible.length;

    const totalQuery = db
      .select({ total: count() })
      .from(courses)
      .innerJoin(users, eq(courses.teacherId, users.id))
      .where(and(...filters));

    const rowsQuery = db
      .select({
        id: courses.id,
        title: courses.title,
        description: courses.description,
        courseType: courses.courseType,
        semester: courses.semester,
        image: courses.image,
        teacherId: users.id,
        teacherName: users.name,
        teacherSlug: users.landingSlug,
        teacherTheme: users.landingTheme,
        teacherIsTopTeacher: users.isTopTeacher,
        subjectId: categories.id,
        subject: categories.name,
        gradeId: grades.id,
        grade: grades.name,
      })
      .from(courses)
      .innerJoin(users, eq(courses.teacherId, users.id))
      .leftJoin(categories, eq(users.subjectCategoryId, categories.id))
      .leftJoin(grades, eq(courses.gradeId, grades.id))
      .where(and(...filters))
      .orderBy(asc(courses.title))
      .limit(limit)
      .offset(offset);

    const [[totalRow], rows] = await Promise.all([totalQuery, rowsQuery]);
    const total = Number(totalRow?.total ?? 0);

    const needsFullFilterFacets = hasExtraFilters || page > 1 || total > rows.length;
    const all = needsFullFilterFacets
      ? await db
          .select({
            teacherId: users.id,
            teacherName: users.name,
            teacherSlug: users.landingSlug,
            subjectId: categories.id,
            subjectName: categories.name,
            gradeId: grades.id,
            gradeName: grades.name,
            semester: courses.semester,
          })
          .from(courses)
          .innerJoin(users, eq(courses.teacherId, users.id))
          .leftJoin(categories, eq(users.subjectCategoryId, categories.id))
          .leftJoin(grades, eq(courses.gradeId, grades.id))
          .where(and(...visible))
          .orderBy(asc(users.name), asc(courses.title))
      : null;

    const filterRows =
      all ??
      rows.map((r) => ({
        teacherId: r.teacherId,
        teacherName: r.teacherName,
        teacherSlug: r.teacherSlug,
        subjectId: r.subjectId,
        subjectName: r.subject,
        gradeId: r.gradeId,
        gradeName: r.grade,
        semester: r.semester,
      }));

    const uniq = <T,>(items: T[], key: (item: T) => string | null) => {
      const seen = new Map<string, T>();
      for (const item of items) {
        const id = key(item);
        if (id && !seen.has(id)) seen.set(id, item);
      }
      return [...seen.values()];
    };

    setPaginationHeaders(res, { total, page, limit });

    return {
      courses: await Promise.all(
        rows.map(
          async ({
            image,
            teacherId,
            teacherName,
            teacherSlug,
            teacherTheme,
            teacherIsTopTeacher,
            subjectId: _subjectId,
            gradeId: _gradeId,
            ...course
          }) => ({
            id: course.id,
            title: course.title,
            description: course.description,
            courseType: course.courseType,
            semester: course.semester,
            teacher: {
              id: teacherId,
              name: teacherName,
              slug: teacherSlug!,
              theme: teacherTheme,
              isTopTeacher: teacherIsTopTeacher,
            },
            subject: course.subject,
            grade: course.grade,
            imageUrl: await this.signed(image),
          }),
        ),
      ),
      filters: {
        teachers: uniq(
          filterRows.map((r) => ({ id: r.teacherId, name: r.teacherName, slug: r.teacherSlug! })),
          (r) => r.id,
        ),
        subjects: uniq(
          filterRows
            .filter((r): r is typeof r & { subjectId: string; subjectName: string } =>
              Boolean(r.subjectId && r.subjectName),
            )
            .map((r) => ({ id: r.subjectId, name: r.subjectName })),
          (r) => r.id,
        ),
        grades: uniq(
          filterRows
            .filter((r): r is typeof r & { gradeId: string; gradeName: string } =>
              Boolean(r.gradeId && r.gradeName),
            )
            .map((r) => ({ id: r.gradeId, name: r.gradeName })),
          (r) => r.id,
        ),
        semesters: [...new Set(filterRows.map((r) => r.semester).filter((s): s is string => !!s))],
      },
      pagination: {
        page,
        limit,
        total,
        totalPages: Math.max(1, Math.ceil(total / limit)),
      },
    };
  }

  @Public()
  @Get('api/public/teachers/:slug')
  async teacher(@Param('slug') slug: string): Promise<PublicTeacherPage> {
    const cacheKey = CACHE_KEYS.publicTeacher(slug);
    const cached = await this.redis?.getJson<PublicTeacherPage>(cacheKey);
    if (cached) return cached;

    const teacher = await this.publishedTeacher(slug);
    const [list, reviewStats, support] = await Promise.all([
      db
        .select({
          id: courses.id,
          title: courses.title,
          description: courses.description,
          courseType: courses.courseType,
          image: courses.image,
        })
        .from(courses)
        .where(
          and(
            eq(courses.teacherId, teacher.id),
            eq(courses.isPublished, true),
            isNull(courses.deletedAt),
          ),
        )
        .orderBy(asc(courses.title)),
      this.reviews.getPublicApprovedReviews(teacher.id),
      this.support(),
    ]);

    const [publicTeacher, publicCourses] = await Promise.all([
      this.publicTeacherFromRow(slug, teacher, {
        ratingAverage: reviewStats.ratingAverage,
        ratingCount: reviewStats.ratingCount,
      }),
      Promise.all(
        list.map(async ({ image, ...course }) =>
          serializePublicCourseCard(course, await this.signed(image)),
        ),
      ),
    ]);
    const payload: PublicTeacherPage = {
      teacher: publicTeacher,
      courses: publicCourses,
      reviews: reviewStats.reviews,
      support,
    };
    await this.redis?.setJson(cacheKey, payload, CACHE_TTL_SEC.publicTeacher);
    return payload;
  }

  @Public()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post('api/public/analytics/visit')
  @HttpCode(HttpStatus.OK)
  async recordLandingVisit(
    @Body(new ZodBodyPipe(LandingVisitDto)) dto: z.infer<typeof LandingVisitDto>,
  ) {
    await this.usage.track({
      event: 'landing.visit',
      metadata: {
        path: dto.path,
        utmSource: dto.utmSource?.trim() || null,
        utmMedium: dto.utmMedium?.trim() || null,
        utmCampaign: dto.utmCampaign?.trim() || null,
        referrer: dto.referrer?.trim() || null,
      },
    });
    return { ok: true as const };
  }

  @Public()
  @Get('api/public/teachers/:slug/courses/:courseId')
  async course(@Param('slug') slug: string, @Param('courseId') courseId: string) {
    const teacher = await this.publishedTeacher(slug);
    const [row] = await db
      .select({
        course: courses,
        gradeName: grades.name,
        categoryName: categories.name,
      })
      .from(courses)
      .leftJoin(grades, eq(courses.gradeId, grades.id))
      .leftJoin(categories, eq(courses.categoryId, categories.id))
      .where(
        and(
          eq(courses.id, courseId),
          eq(courses.teacherId, teacher.id),
          eq(courses.isPublished, true),
          isNull(courses.deletedAt),
        ),
      )
      .limit(1);
    if (!row) throw new NotFoundException('Course not found');
    const { course, gradeName, categoryName } = row;

    const [mods, publicTeacher, courseImageUrl, support] = await Promise.all([
      db
        .select({ id: modules.id, title: modules.title })
        .from(modules)
        .where(eq(modules.courseId, course.id))
        .orderBy(asc(modules.displayOrder)),
      this.publicTeacherFromRow(slug, teacher),
      this.signed(course.image),
      this.support(),
    ]);
    const [allLessons, extraLessonMods] = mods.length
      ? await Promise.all([
          db
            .select({ moduleId: lessons.moduleId, title: lessons.title })
            .from(lessons)
            .where(
              and(
                inArray(lessons.moduleId, mods.map((m) => m.id)),
                isNull(lessons.groupId),
              ),
            )
            .orderBy(asc(lessons.displayOrder), asc(lessons.createdAt), asc(lessons.id)),
          db
            .selectDistinct({ moduleId: lessons.moduleId })
            .from(lessons)
            .where(
              and(
                inArray(lessons.moduleId, mods.map((m) => m.id)),
                isNotNull(lessons.groupId),
              ),
            ),
        ])
      : [[], []];
    const extraLessonModuleIds = new Set(extraLessonMods.map((r) => r.moduleId));

    return {
      teacher: publicTeacher,
      course: serializePublicCourseDetail(course, {
        imageUrl: courseImageUrl,
        gradeName,
        categoryName,
      }),
      modules: mods
        .map((m) => ({
          ...m,
          lessons: allLessons.filter((l) => l.moduleId === m.id).map((l) => l.title),
        }))
        .filter((m) => m.lessons.length > 0 || !extraLessonModuleIds.has(m.id)),
      support,
    };
  }
}

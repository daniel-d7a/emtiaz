import { Controller, Get, Headers, NotFoundException, Param, Query, Res } from '@nestjs/common';
import type { Response } from 'express';
import { and, asc, eq, ilike, inArray, isNull, isNotNull, type SQL } from 'drizzle-orm';
import { Public } from '../../auth/public.decorator';
import { db } from '../../db';
import { StorageService } from '../storage/storage.service';
import { NotificationSettingsService } from '../notifications/notification-settings.service';
import { AppConfig, config as defaultConfig } from '../../config/env';
import { isSyntheticEmail } from '../../lib/synthetic-email';
import { categories, courses, grades, lessons, modules, plans, users } from '../../db/schema';
import type { PublicPlansResponse, TeacherSummary } from '../../../shared/api';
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
    private readonly config: AppConfig = defaultConfig,
  ) {}

  private async publishedTeacher(slug: string) {
    const [teacher] = await db
      .select({
        id: users.id,
        name: users.name,
        email: users.email,
        phoneNumber: users.phoneNumber,
        bio: users.landingBio,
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

  private async publicTeacher(slug: string) {
    const teacher = await this.publishedTeacher(slug);
    const { id: _id, image, banner, email, ...rest } = teacher;
    return serializePublicTeacher({
      ...rest,
      isTopTeacher: teacher.isTopTeacher,
      email: isSyntheticEmail(email) ? null : email,
      avatarUrl: image ? `/api/public/teachers/${slug}/avatar` : null,
      bannerUrl: await this.signed(banner),
    });
  }

  private async support() {
    const settings = await this.settings.get();
    return serializePublicSupport({
      email: settings.supportEmail,
      phone: settings.supportPhone,
      whatsapp: settings.supportWhatsapp,
    });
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
      support: await this.support(),
    };
  }

  @Public()
  @Get('api/public/plans')
  async listPublicPlans(@Headers('cf-ipcountry') countryHeader?: string | string[]): Promise<PublicPlansResponse> {
    const settings = await this.settings.get();
    const rows = await db
      .select()
      .from(plans)
      .where(eq(plans.isPublic, true))
      .orderBy(asc(plans.displayOrder));

    const country = (Array.isArray(countryHeader) ? countryHeader[0] : countryHeader)?.trim().toUpperCase();
    const defaultCurrency = country ? (country === 'EG' ? 'EGP' : 'OMR') : undefined;

    return {
      plans: rows.map(serializePublicPlan),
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
    const teachers = await db
      .select({ slug: users.landingSlug })
      .from(users)
      .where(
        and(
          eq(users.role, 'TEACHER'),
          eq(users.landingPublished, true),
          eq(users.isActive, true),
          isNull(users.deletedAt),
        ),
      );
    const base = this.config.publicBaseUrl;
    const publishedCourses = await db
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
      );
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
    },
  ) {
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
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

    const rows = await db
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
        subject: categories.name,
        grade: grades.name,
      })
      .from(courses)
      .innerJoin(users, eq(courses.teacherId, users.id))
      .leftJoin(categories, eq(users.subjectCategoryId, categories.id))
      .leftJoin(grades, eq(courses.gradeId, grades.id))
      .where(and(...filters))
      .orderBy(asc(courses.title));

    const all = await db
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
      .orderBy(asc(users.name), asc(courses.title));

    const uniq = <T,>(items: T[], key: (item: T) => string | null) => {
      const seen = new Map<string, T>();
      for (const item of items) {
        const id = key(item);
        if (id && !seen.has(id)) seen.set(id, item);
      }
      return [...seen.values()];
    };

    return {
      courses: await Promise.all(
        rows.map(async ({ image, teacherId, teacherName, teacherSlug, teacherTheme, teacherIsTopTeacher, ...course }) => ({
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
        })),
      ),
      filters: {
        teachers: uniq(
          all.map((r) => ({ id: r.teacherId, name: r.teacherName, slug: r.teacherSlug! })),
          (r) => r.id,
        ),
        subjects: uniq(
          all.map((r) => ({ id: r.subjectId, name: r.subjectName })),
          (r) => r.id,
        ),
        grades: uniq(
          all.map((r) => ({ id: r.gradeId, name: r.gradeName })),
          (r) => r.id,
        ),
        semesters: [...new Set(all.map((r) => r.semester).filter((s): s is string => !!s))],
      },
    };
  }

  @Public()
  @Get('api/public/teachers/:slug')
  async teacher(@Param('slug') slug: string) {
    const teacher = await this.publishedTeacher(slug);
    const list = await db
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
      .orderBy(asc(courses.title));

    const publicCourses = await Promise.all(
      list.map(async ({ image, ...course }) =>
        serializePublicCourseCard(course, await this.signed(image)),
      ),
    );
    return {
      teacher: await this.publicTeacher(slug),
      courses: publicCourses,
      support: await this.support(),
    };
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

    const mods = await db
      .select({ id: modules.id, title: modules.title })
      .from(modules)
      .where(eq(modules.courseId, course.id))
      .orderBy(asc(modules.displayOrder));
    const allLessons = mods.length
      ? await db
          .select({ moduleId: lessons.moduleId, title: lessons.title })
          .from(lessons)
          .where(inArray(lessons.moduleId, mods.map((m) => m.id)))
          .orderBy(asc(lessons.displayOrder))
      : [];

    return {
      teacher: await this.publicTeacher(slug),
      course: serializePublicCourseDetail(course, {
        imageUrl: await this.signed(course.image),
        gradeName,
        categoryName,
      }),
      modules: mods.map((m) => ({
        ...m,
        lessons: allLessons.filter((l) => l.moduleId === m.id).map((l) => l.title),
      })),
      support: await this.support(),
    };
  }
}

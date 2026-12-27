import 'dotenv/config';
import request from 'supertest';
import { STUDENT1, TEACHER, closeApp, getApp, getUserByEmail, login, seedWorld, testPool } from '../../db/test-helpers';
import { PublicController } from './public.controller';
import { OnboardingController } from '../onboarding/onboarding.controller';

jest.setTimeout(120000);

let server: any;

beforeAll(async () => {
  server = (await getApp()).server;
  await seedWorld();
});

afterAll(async () => {
  await closeApp();
  await testPool.end();
});

describe('public teacher landing', () => {
  it('serves site branding and support contacts', async () => {
    const res = await request(server).get('/api/public/site');
    expect(res.status).toBe(200);
    expect(res.body.branding.primaryColor).toMatch(/^#[0-9a-f]{6}$/i);
    expect(res.body.branding.secondaryColor).toMatch(/^#[0-9a-f]{6}$/i);
    expect(res.body.support).toHaveProperty('email');
  });

  it('serves a published teacher page without private fields', async () => {
    const teacher = (await login(server, TEACHER.email, TEACHER.password)).session;
    const theme = {
      layout: 'split',
      primary: '#1D4ED8',
      secondary: '#B45309',
      marquee: 'Welcome to physics',
      arabicFont: 'tajawal',
      englishFont: 'inter',
    };
    const set = await teacher.patch('/api/me').send({
      landingSlug: 'salim-physics',
      landingBio: 'Physics for everyone',
      landingTheme: theme,
      landingPublished: true,
    });
    expect(set.status).toBe(200);
    expect(set.body.landingTheme).toEqual(theme);

    const freshSession = await login(server, TEACHER.email, TEACHER.password);
    const sessionBody = await freshSession.session.get('/api/auth/get-session');
    expect(sessionBody.body.user.landingSlug).toBe('salim-physics');

    const page = await request(server).get('/api/public/teachers/salim-physics');
    expect(page.status).toBe(200);
    expect(page.body.teacher.name).toBe(TEACHER.name);
    expect(page.body.teacher.bio).toBe('Physics for everyone');
    expect(page.body.teacher.theme).toEqual(theme);
    expect(page.body.teacher.email).toBe(TEACHER.email);
    expect(page.body.support).toHaveProperty('email');
    const course = page.body.courses.find((c: any) => c.title === 'Physics 10');
    expect(course).toBeTruthy();

    const catalog = await request(server).get('/api/public/courses?search=Physics');
    expect(catalog.status).toBe(200);
    const catalogCourse = catalog.body.courses.find((c: any) => c.id === course.id);
    expect(catalogCourse).toBeTruthy();
    expect(catalogCourse.teacher.slug).toBe('salim-physics');
    expect(catalog.body.filters.teachers.some((t: any) => t.slug === 'salim-physics')).toBe(true);

    const filtered = await request(server).get(
      `/api/public/courses?teacherId=${catalogCourse.teacher.id}&courseType=ACADEMIC`,
    );
    expect(filtered.body.courses.every((c: any) => c.teacher.id === catalogCourse.teacher.id)).toBe(true);
    expect(
      (await request(server).get('/api/public/courses?courseType=NOPE')).body.courses.length,
    ).toBeGreaterThan(0);

    const detail = await request(server).get(
      `/api/public/teachers/salim-physics/courses/${course.id}`,
    );
    expect(detail.status).toBe(200);
    expect(detail.body.course.title).toBe('Physics 10');
    expect(detail.body.course).not.toHaveProperty('deletedAt');
    expect(detail.body.course).not.toHaveProperty('image');
    expect(detail.body.course).toHaveProperty('gradeName');
    expect(detail.body.course).toHaveProperty('categoryName');
    expect(detail.body.modules[0].lessons.length).toBeGreaterThan(0);
    expect(detail.body.teacher.name).toBe(TEACHER.name);
    expect(detail.body.teacher).toHaveProperty('avatarUrl');
    expect(detail.body.teacher).toHaveProperty('subject');

    const sitemap = await request(server).get('/sitemap.xml');
    expect(sitemap.status).toBe(200);
    expect(sitemap.text).toContain('/t/salim-physics');
    expect(sitemap.text).toContain('<urlset');
    const robots = await request(server).get('/robots.txt');
    expect(robots.text).toContain('Sitemap:');

    expect((await request(server).get('/api/public/teachers/salim-physics/avatar')).status).toBe(404);

    const hidden = await teacher.patch('/api/me').send({ landingPublished: false });
    expect(hidden.status).toBe(200);
    expect((await request(server).get('/api/public/teachers/salim-physics')).status).toBe(404);
    expect((await request(server).get('/api/public/courses')).body.courses).toHaveLength(0);
  });

  it('rejects invalid slugs and non-teacher pages', async () => {
    const teacher = (await login(server, TEACHER.email, TEACHER.password)).session;
    expect((await teacher.patch('/api/me').send({ landingSlug: 'Bad Slug!' })).status).toBe(400);
    expect(
      (
        await teacher.patch('/api/me').send({
          landingTheme: {
            layout: 'split',
            primary: 'teal',
            secondary: '#B45309',
            marquee: '',
            arabicFont: 'tajawal',
            englishFont: 'inter',
          },
        })
      ).status,
    ).toBe(400);

    const student = (await login(server, STUDENT1.email, STUDENT1.password)).session;
    expect((await student.patch('/api/me').send({ landingSlug: 'aisha' })).status).toBe(400);
  });

  it('masks synthetic @phone.emtyazapp.com emails as null on public teacher storefront', async () => {
    const teacherUser = await getUserByEmail(TEACHER.email);
    const originalEmail = TEACHER.email;
    try {
      await testPool.query(
        `UPDATE "user" SET email = '96890000001@phone.emtyazapp.com', landing_published = true WHERE id = $1`,
        [teacherUser.id],
      );
      const res = await request(server).get('/api/public/teachers/salim-physics');
      expect(res.status).toBe(200);
      expect(res.body.teacher.email).toBeNull();
    } finally {
      await testPool.query(
        `UPDATE "user" SET email = $1, landing_published = false WHERE id = $2`,
        [originalEmail, teacherUser.id],
      );
    }
  });

  describe('GET /api/public/plans', () => {
    it('returns only public plans ordered by displayOrder with settings', async () => {
      const res = await request(server).get('/api/public/plans');
      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('plans');
      expect(res.body.yearlyPlanDiscountEnabled).toBe(false);
      expect(res.body.supportWhatsapp).toBe('+201551937083');

      const slugs = res.body.plans.map((p: any) => p.slug);
      expect(slugs).toEqual(['free', 'early-bird']);
      expect(slugs).not.toContain('pro');
      expect(slugs).not.toContain('ultimate');

      const free = res.body.plans.find((p: any) => p.slug === 'free');
      expect(free.monthlyPriceOmr).toBe(0);
      expect(free.monthlyPriceEgp).toBe(0);
      expect(free.maxStudents).toBe(10);
      expect(free.maxStorageBytes).toBe(1073741824);
      expect(free.trialDays).toBe(0);

      const earlyBird = res.body.plans.find((p: any) => p.slug === 'early-bird');
      expect(earlyBird.monthlyPriceOmr).toBe(5);
      expect(earlyBird.monthlyPriceEgp).toBe(300);
      expect(earlyBird.maxStudents).toBe(500);
      expect(earlyBird.maxStorageBytes).toBe(107374182400);
      expect(earlyBird.trialDays).toBe(30);
    });

    it('defaults currency from CF-IPCountry header (EG -> EGP, OM -> OMR, other -> USD)', async () => {
      const egRes = await request(server).get('/api/public/plans').set('CF-IPCountry', 'EG');
      expect(egRes.status).toBe(200);
      expect(egRes.body.defaultCurrency).toBe('EGP');

      const omRes = await request(server).get('/api/public/plans').set('CF-IPCountry', 'OM');
      expect(omRes.status).toBe(200);
      expect(omRes.body.defaultCurrency).toBe('OMR');

      const saRes = await request(server).get('/api/public/plans').set('CF-IPCountry', 'SA');
      expect(saRes.status).toBe(200);
      expect(saRes.body.defaultCurrency).toBe('USD');
    });
  });

  describe('GET /api/public/top-teachers', () => {
    it('returns only published active teachers who hold the isTopTeacher badge', async () => {
      const teacherUser = await getUserByEmail(TEACHER.email);
      const initial = await request(server).get('/api/public/top-teachers');
      expect(initial.status).toBe(200);
      expect(initial.body.some((t: any) => t.id === teacherUser.id)).toBe(false);

      await testPool.query(
        `UPDATE "user" SET is_top_teacher = true, landing_published = true, landing_slug = 'salim-top', landing_bio = 'Top physics teacher' WHERE id = $1`,
        [teacherUser.id],
      );

      const res = await request(server).get('/api/public/top-teachers');
      expect(res.status).toBe(200);
      const top = res.body.find((t: any) => t.id === teacherUser.id);
      expect(top).toBeDefined();
      expect(top.name).toBe(TEACHER.name);
      expect(top.landingSlug).toBe('salim-top');
      expect(top.landingBio).toBe('Top physics teacher');
      expect(top.isTopTeacher).toBe(true);
      expect(top).toHaveProperty('image');
      expect(top).toHaveProperty('subject');

      const storefront = await request(server).get('/api/public/teachers/salim-top');
      expect(storefront.status).toBe(200);
      expect(storefront.body.teacher.isTopTeacher).toBe(true);

      await testPool.query(`UPDATE "user" SET landing_published = false WHERE id = $1`, [teacherUser.id]);
      const unpub = await request(server).get('/api/public/top-teachers');
      expect(unpub.body.some((t: any) => t.id === teacherUser.id)).toBe(false);

      await testPool.query(
        `UPDATE "user" SET is_top_teacher = false, landing_published = false WHERE id = $1`,
        [teacherUser.id],
      );
    });
  });

  describe('catalogue pagination & strict throttling', () => {
    it('supports page/limit pagination and exposes X-Total-Count, X-Page, X-Limit headers', async () => {
      const teacher = (await login(server, TEACHER.email, TEACHER.password)).session;
      await teacher.patch('/api/me').send({
        landingSlug: 'salim-paginated',
        landingPublished: true,
      });

      const secondCourse = await teacher.post('/api/teacher/courses').send({
        title: 'Zeta Chemistry 10',
        courseType: 'ACADEMIC',
        gradeId: (
          await testPool.query(`SELECT id FROM grades WHERE country='OM' LIMIT 1`)
        ).rows[0].id,
      });
      expect(secondCourse.status).toBe(201);

      const page1 = await request(server).get('/api/public/courses?page=1&limit=1');
      expect(page1.status).toBe(200);
      expect(page1.body.courses).toHaveLength(1);
      expect(page1.body.pagination).toEqual({
        page: 1,
        limit: 1,
        total: 2,
        totalPages: 2,
      });
      expect(page1.headers['x-total-count']).toBe('2');
      expect(page1.headers['x-page']).toBe('1');
      expect(page1.headers['x-limit']).toBe('1');

      const page2 = await request(server).get('/api/public/courses?page=2&limit=1');
      expect(page2.status).toBe(200);
      expect(page2.body.courses).toHaveLength(1);
      expect(page2.body.courses[0].id).not.toBe(page1.body.courses[0].id);

      await testPool.query(`DELETE FROM courses WHERE id = $1`, [secondCourse.body.id]);
      await teacher.patch('/api/me').send({ landingPublished: false });
    });

    it('applies strict @Throttle limits on check-availability and public courses', () => {
      const checkAvailLimit = Reflect.getMetadata(
        'THROTTLER:LIMITdefault',
        OnboardingController.prototype.checkAvailability,
      );
      const publicCoursesLimit = Reflect.getMetadata(
        'THROTTLER:LIMITdefault',
        PublicController.prototype.catalogue,
      );
      expect(checkAvailLimit).toBeLessThanOrEqual(30);
      expect(publicCoursesLimit).toBeLessThanOrEqual(100);
    });
  });
});

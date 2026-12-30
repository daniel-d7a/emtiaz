import 'dotenv/config';
import request from 'supertest';
import { eq } from 'drizzle-orm';
import {
  ADMIN,
  STUDENT1,
  TEACHER,
  closeApp,
  getApp,
  login,
  seedWorld,
  testPool,
} from '../../db/test-helpers';
import { config } from '../../config/env';
import { db } from '../../db';
import { inboxNotifications, notifications, users } from '../../db/schema';
import { countryCurrency, isValidPhoneForCountry, normalizePhone } from '../../lib/phone';

jest.setTimeout(120000);

describe('Arab countries, USD pricing, intro video, reviews, analytics, changelog & Telegram dispatcher', () => {
  let server: any;
  let world: Awaited<ReturnType<typeof seedWorld>>;

  beforeAll(async () => {
    ({ server } = await getApp());
    world = await seedWorld();
  });

  afterAll(async () => {
    await closeApp();
    await testPool.end();
  });

  it('supports all Arab countries, phone normalization, fallback grades, and USD pricing', async () => {
    expect(countryCurrency('OM')).toBe('OMR');
    expect(countryCurrency('EG')).toBe('EGP');
    expect(countryCurrency('JO')).toBe('USD');
    expect(countryCurrency('YE')).toBe('USD');
    expect(countryCurrency('SA')).toBe('USD');

    expect(normalizePhone('0791234567', 'JO')).toBe('+962791234567');
    expect(isValidPhoneForCountry('+962791234567', 'JO')).toBe(true);
    expect(normalizePhone('0771234567', 'YE')).toBe('+967771234567');
    expect(isValidPhoneForCountry('+967771234567', 'YE')).toBe(true);

    // Jordan teacher signup with UTM attribution
    const reg = await request(server)
      .post('/api/onboarding/teacher')
      .send({
        name: 'Jordan Teacher',
        email: 'jo.teacher@test.om',
        password: 'password123',
        phoneNumber: '0791234567',
        country: 'JO',
        courseFocus: 'GENERAL',
        subject: 'Physics',
        signupSource: 'instagram',
        signupMedium: 'paid',
        signupCampaign: 'jordan-launch',
        signupLandingPage: '/landing/teachers',
      })
      .expect(201);

    expect(reg.body.user.country).toBe('JO');
    expect(reg.body.user.phoneNumber).toBe('+962791234567');

    // Public plans with Jordan header returns USD as defaultCurrency and includes USD fields
    const plansRes = await request(server)
      .get('/api/public/plans')
      .set('cf-ipcountry', 'JO')
      .expect(200);
    expect(plansRes.body.defaultCurrency).toBe('USD');
    expect(plansRes.body.plans.length).toBeGreaterThan(0);
    expect(typeof plansRes.body.plans[0].monthlyPriceUsd).toBe('number');

    // Grades endpoint for JO falls back to OTHER Grade 1-12
    const gradesRes = await request(server)
      .get('/api/onboarding/grades?country=JO')
      .expect(200);
    expect(gradesRes.body.length).toBe(12);
    expect(gradesRes.body[0].country).toBe('OTHER');

    // Entitlements for Jordan teacher uses USD
    const { session: joTeacher } = await login(server, 'jo.teacher@test.om', 'password123');
    const entRes = await joTeacher.get('/api/teacher/entitlements').expect(200);
    expect(entRes.body.country).toBe('JO');
    expect(entRes.body.currency).toBe('USD');
  });

  it('validates teacher intro video, student review authz/moderation, and exposes both on /api/public/teachers/:slug', async () => {
    const { session: teacher } = await login(server, TEACHER.email, TEACHER.password);
    const { session: student } = await login(server, STUDENT1.email, STUDENT1.password);

    // Create a fresh unenrolled student to verify 403
    await request(server)
      .post('/api/onboarding/student')
      .send({
        name: 'Outsider Student',
        email: 'outsider@student.om',
        password: 'password123',
        phoneNumber: '94112233',
        country: 'OM',
      })
      .expect(201);
    const { session: outsider } = await login(server, 'outsider@student.om', 'password123');

    // Reject unsupported video host
    await teacher
      .patch('/api/me')
      .send({ landingVideoUrl: 'https://evil.example.com/embed.mp4' })
      .expect(400);

    // Publish teacher landing with valid YouTube intro video
    await teacher
      .patch('/api/me')
      .send({
        landingSlug: 'salim-demo',
        landingBio: 'Physics specialist',
        landingVideoUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        landingPublished: true,
      })
      .expect(200);

    // Unenrolled student cannot review teacher (403)
    await outsider
      .post(`/api/student/teachers/${world.teacher.id}/reviews`)
      .send({ rating: 5, comment: 'Unenrolled attempt' })
      .expect(403);

    // Enrolled student submits review (starts PENDING)
    const subRes = await student
      .post(`/api/student/teachers/${world.teacher.id}/reviews`)
      .send({ rating: 5, comment: 'أفضل معلم فيزياء!' })
      .expect(201);
    expect(subRes.body.status).toBe('PENDING');
    expect(subRes.body.verified).toBe(true);

    // Public page does not show PENDING reviews yet
    const pubBefore = await request(server)
      .get('/api/public/teachers/salim-demo')
      .expect(200);
    expect(pubBefore.body.teacher.introVideoUrl).toBe('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    expect(pubBefore.body.reviews).toHaveLength(0);

    // Invalid UUID param returns 400 rather than 500
    await teacher
      .patch('/api/teacher/reviews/not-a-uuid')
      .send({ status: 'APPROVED' })
      .expect(400);

    // Teacher approves student review
    await teacher
      .patch(`/api/teacher/reviews/${subRes.body.id}`)
      .send({ status: 'APPROVED' })
      .expect(200);

    // Teacher adds a curated testimonial
    const curated = await teacher
      .post('/api/teacher/reviews')
      .send({ authorName: 'ولي أمر طالب', rating: 4, comment: 'تحسن مستوى ابني كثيراً' })
      .expect(201);
    expect(curated.body.verified).toBe(false);
    expect(curated.body.status).toBe('APPROVED');

    // Public page now shows both approved reviews + rating summary
    const pubAfter = await request(server)
      .get('/api/public/teachers/salim-demo')
      .expect(200);
    expect(pubAfter.body.reviews).toHaveLength(2);
    expect(pubAfter.body.teacher.ratingCount).toBe(2);
    expect(pubAfter.body.teacher.ratingAverage).toBe(4.5);

    // Teacher reviews endpoint returns paginated shape
    const page1 = await teacher
      .get('/api/teacher/reviews?page=1&limit=1')
      .expect(200);
    expect(page1.body.items).toHaveLength(1);
    expect(page1.body.pagination).toEqual({
      page: 1,
      limit: 1,
      total: 2,
      totalPages: 2,
    });
    const page2 = await teacher
      .get('/api/teacher/reviews?page=2&limit=1')
      .expect(200);
    expect(page2.body.items).toHaveLength(1);
    expect(page2.body.items[0].id).not.toBe(page1.body.items[0].id);
  });

  it('tracks landing visits + signup attribution for admin analytics and marks changelog seen', async () => {
    await request(server)
      .post('/api/public/analytics/visit')
      .send({
        path: '/landing/teachers',
        utmSource: 'facebook',
        utmMedium: 'cpc',
        utmCampaign: 'oman-q1',
      })
      .expect(200);

    await request(server)
      .post('/api/onboarding/teacher')
      .send({
        name: 'UTM Teacher',
        email: 'utm.teacher@test.om',
        password: 'password123',
        phoneNumber: '91234567',
        country: 'OM',
        courseFocus: 'GENERAL',
        subject: 'Math',
        signupSource: 'facebook',
        signupMedium: 'cpc',
        signupCampaign: 'oman-q1',
        signupLandingPage: '/landing/teachers',
      })
      .expect(201);

    const { session: admin } = await login(server, ADMIN.email, ADMIN.password);
    const landingRes = await admin.get('/api/admin/analytics/landing?days=30').expect(200);
    expect(landingRes.body.totalVisits).toBeGreaterThanOrEqual(1);
    expect(landingRes.body.attributedSignups).toBeGreaterThanOrEqual(1);
    expect(landingRes.body.attributedTeacherSignups).toBeGreaterThanOrEqual(1);
    expect(landingRes.body.bySource.some((s: any) => s.source === 'facebook')).toBe(true);

    // Changelog seen persistence
    const { session: teacher } = await login(server, TEACHER.email, TEACHER.password);
    await teacher
      .patch('/api/me/changelog-seen')
      .send({ lastSeenChangelogId: '2026-12-23-telegram-reviews-arab-countries' })
      .expect(200);

    const meRes = await teacher.get('/api/me').expect(200);
    expect(meRes.body.user.lastSeenChangelogId).toBe(
      '2026-12-23-telegram-reviews-arab-countries',
    );
  });

  it('links student DM and teacher Telegram channel via single bot webhook and dispatches notifications per teacher rules', async () => {
    const { session: teacher } = await login(server, TEACHER.email, TEACHER.password);
    const { session: student } = await login(server, STUDENT1.email, STUDENT1.password);

    // 1. Student requests DM connect link
    const dmLink = await student.post('/api/notifications/telegram/connect-link').expect(201);
    expect(dmLink.body.code).toMatch(/^DM-/);

    // Simulate Telegram webhook /start DM-XXXX
    await request(server)
      .post('/api/public/telegram/webhook')
      .send({
        message: {
          chat: { id: 100200300, type: 'private', username: 'student_tg' },
          from: { username: 'student_tg' },
          text: `/start ${dmLink.body.code}`,
        },
      })
      .expect(200);

    const status = await student.get('/api/notifications/telegram/status').expect(200);
    expect(status.body.linked).toBe(true);
    expect(status.body.username).toBe('student_tg');

    // 2. Teacher requests channel/group connect code for their group
    const chLink = await teacher
      .post('/api/teacher/notifications/telegram/channel-link')
      .send({ groupId: world.group1 })
      .expect(201);
    expect(chLink.body.code).toMatch(/^CH-/);
    expect(chLink.body.linkCommand).toBe(`/link ${chLink.body.code}`);

    // Simulate Telegram channel_post with /link CH-XXXX
    await request(server)
      .post('/api/public/telegram/webhook')
      .send({
        channel_post: {
          chat: { id: -100999888, type: 'channel', title: 'Physics Grade 10 Channel' },
          text: chLink.body.linkCommand,
        },
      })
      .expect(200);

    const targets = await teacher
      .get('/api/teacher/notifications/telegram/targets')
      .expect(200);
    expect(targets.body).toHaveLength(1);
    expect(targets.body[0].title).toBe('Physics Grade 10 Channel');
    expect(targets.body[0].groupId).toBe(world.group1);

    // 3. Teacher toggles rules and locks then unlocks a lesson to trigger NEW_LECTURE dispatch
    await teacher
      .put('/api/teacher/notifications/rules')
      .send({
        rules: [
          { eventType: 'NEW_LECTURE', channel: 'IN_APP', enabled: true },
          { eventType: 'NEW_LECTURE', channel: 'TELEGRAM_DM', enabled: true },
          { eventType: 'NEW_LECTURE', channel: 'TELEGRAM_CHANNEL', enabled: true },
        ],
      })
      .expect(200);

    await teacher
      .patch(`/api/teacher/groups/${world.group1}/lessons/${world.lesson1}/access`)
      .send({ isUnlocked: false })
      .expect(200);

    await teacher
      .patch(`/api/teacher/groups/${world.group1}/lessons/${world.lesson1}/access`)
      .send({ isUnlocked: true })
      .expect(200);

    const inboxRows = await db
      .select()
      .from(inboxNotifications)
      .where(eq(inboxNotifications.userId, world.s1.id));
    expect(inboxRows.some((r) => r.message.includes('تم فتح درس جديد'))).toBe(true);

    const tgRows = await db
      .select()
      .from(notifications)
      .where(eq(notifications.channel, 'telegram'));
    expect(tgRows.some((r) => r.recipient === '100200300' && r.type === 'NEW_LECTURE')).toBe(true);
    expect(tgRows.some((r) => r.recipient === '-100999888' && r.type === 'NEW_LECTURE')).toBe(true);

    // 4. Student disconnect clears telegram_chat_id
    await student.delete('/api/notifications/telegram/disconnect').expect(200);
    const [u] = await db.select().from(users).where(eq(users.id, world.s1.id));
    expect(u.telegramChatId).toBeNull();

    // 5. Webhook secret enforcement (401 when secret set and mismatched, or when bot token set without secret)
    const prevSecret = config.env.TELEGRAM_WEBHOOK_SECRET;
    const prevToken = config.env.TELEGRAM_BOT_TOKEN;
    try {
      (config.env as any).TELEGRAM_WEBHOOK_SECRET = 'super-secret-token';
      await request(server)
        .post('/api/public/telegram/webhook')
        .send({ message: { chat: { id: 1, type: 'private' }, text: '/start DM-000000' } })
        .expect(401);
      await request(server)
        .post('/api/public/telegram/webhook')
        .set('x-telegram-bot-api-secret-token', 'wrong-secret')
        .send({ message: { chat: { id: 1, type: 'private' }, text: '/start DM-000000' } })
        .expect(401);
      await request(server)
        .post('/api/public/telegram/webhook')
        .set('x-telegram-bot-api-secret-token', 'super-secret-token')
        .send({ message: { chat: { id: 1, type: 'private' }, text: 'hello' } })
        .expect(200);

      (config.env as any).TELEGRAM_WEBHOOK_SECRET = undefined;
      (config.env as any).TELEGRAM_BOT_TOKEN = '123456:fake-bot-token';
      await request(server)
        .post('/api/public/telegram/webhook')
        .send({ message: { chat: { id: 1, type: 'private' }, text: 'hello' } })
        .expect(401);
    } finally {
      (config.env as any).TELEGRAM_WEBHOOK_SECRET = prevSecret;
      (config.env as any).TELEGRAM_BOT_TOKEN = prevToken;
    }

    // 6. Admin DM linking accepts bare code (with bidi chars) and wrong chat type does not burn token
    const { session: admin } = await login(server, ADMIN.email, ADMIN.password);
    const adminLink = await admin.post('/api/notifications/telegram/connect-link').expect(201);
    expect(adminLink.body.code).toMatch(/^DM-/);

    // Bare /start replies with helpful guidance
    const bareStart = await request(server)
      .post('/api/public/telegram/webhook')
      .send({
        message: {
          chat: { id: 555666777, type: 'private', username: 'admin_tg' },
          from: { username: 'admin_tg' },
          text: '/start',
        },
      })
      .expect(200);
    expect(bareStart.body.handled).toBe(true);
    expect(bareStart.body.linked).toBeUndefined();

    // Sending DM code inside a group must NOT burn the token
    await request(server)
      .post('/api/public/telegram/webhook')
      .send({
        message: {
          chat: { id: -100111222, type: 'group', title: 'Wrong chat' },
          text: `/start ${adminLink.body.code}`,
        },
      })
      .expect(200);

    // Sending bare code with RTL bidi mark in private chat still links the admin
    const adminLinked = await request(server)
      .post('/api/public/telegram/webhook')
      .send({
        message: {
          chat: { id: 555666777, type: 'private', username: 'admin_tg' },
          from: { username: 'admin_tg' },
          text: `\u200F${adminLink.body.code}\u200E`,
        },
      })
      .expect(200);
    expect(adminLinked.body).toEqual({ handled: true, linked: 'USER_DM' });

    const adminStatus = await admin.get('/api/notifications/telegram/status').expect(200);
    expect(adminStatus.body.linked).toBe(true);
    expect(adminStatus.body.username).toBe('admin_tg');

    // 7. Non-Emtyaz 2-letter codes in channels/groups are ignored rather than triggering invalid-token replies
    const unrelatedCode = await request(server)
      .post('/api/public/telegram/webhook')
      .send({
        channel_post: {
          chat: { id: -100999888, type: 'channel', title: 'Physics Grade 10 Channel' },
          text: 'AB-123456',
        },
      })
      .expect(200);
    expect(unrelatedCode.body).toEqual({ handled: false });

    // 8. Telegram group -> supergroup migration updates the linked target chatId
    await request(server)
      .post('/api/public/telegram/webhook')
      .send({
        message: {
          chat: { id: -100999888, type: 'group', title: 'Physics Grade 10 Channel' },
          migrate_to_chat_id: -100777666555,
        },
      })
      .expect(200);

    const migratedTargets = await teacher
      .get('/api/teacher/notifications/telegram/targets')
      .expect(200);
    expect(migratedTargets.body[0].chatId).toBe('-100777666555');
    expect(migratedTargets.body[0].chatType).toBe('supergroup');
  });
});

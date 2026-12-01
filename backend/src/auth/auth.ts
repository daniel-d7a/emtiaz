import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { phoneNumber } from 'better-auth/plugins';
import { db } from '../db';
import * as schema from '../db/schema';
import { isSyntheticEmail, sendResendEmail } from '../modules/notifications/resend-email.sender';
import { config } from '../config/env';

function buildAuthEmailHtml(opts: {
  titleAr: string;
  titleEn: string;
  bodyAr: string;
  bodyEn: string;
  ctaAr: string;
  ctaEn: string;
  url: string;
}): string {
  return `<!doctype html>
<html lang="ar" dir="rtl">
<body style="font-family:system-ui,-apple-system,sans-serif;background:#fafaf9;color:#1c1917;padding:24px;margin:0;">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e7e5e4;border-radius:16px;padding:28px;">
    <div style="font-weight:800;font-size:20px;color:#059669;margin-bottom:16px;">امتياز · Emtyaz</div>
    <h2 style="margin:0 0 8px;font-size:18px;">${opts.titleAr}</h2>
    <p style="margin:0 0 18px;line-height:1.6;color:#44403c;">${opts.bodyAr}</p>
    <a href="${opts.url}" style="display:inline-block;background:#059669;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 20px;border-radius:10px;margin-bottom:22px;">${opts.ctaAr}</a>
    <hr style="border:none;border-top:1px solid #e7e5e4;margin:20px 0;" />
    <div dir="ltr" style="text-align:left;">
      <h3 style="margin:0 0 8px;font-size:16px;">${opts.titleEn}</h3>
      <p style="margin:0 0 14px;line-height:1.6;color:#44403c;">${opts.bodyEn}</p>
      <a href="${opts.url}" style="display:inline-block;background:#059669;color:#ffffff;text-decoration:none;font-weight:700;padding:10px 18px;border-radius:10px;">${opts.ctaEn}</a>
    </div>
  </div>
</body>
</html>`;
}

export const auth = betterAuth({
  baseURL: config.env.BETTER_AUTH_URL,
  database: drizzleAdapter(db, {
    provider: 'pg',
    schema: {
      user: schema.users,
      session: schema.sessions,
      account: schema.accounts,
      verification: schema.verifications,
    },
  }),
  trustedOrigins: config.trustedOrigins,
  // IP-based throttling for credential endpoints (per-account lockout is a
  // future addition; this already makes password spraying slow).
  rateLimit: {
    enabled: !config.isTest,
    window: 60,
    max: 100,
    customRules: {
      '/sign-in/email': { window: 60, max: 10 },
      '/sign-up/email': { window: 60, max: 10 },
      '/sign-in/phone-number': { window: 60, max: 10 },
    },
  },
  emailAndPassword: {
    enabled: true,
    autoSignIn: true,
    revokeSessionsOnPasswordReset: true,
    sendResetPassword: async ({ user, url }) => {
      if (isSyntheticEmail(user.email)) return;
      await sendResendEmail({
        to: user.email,
        subject: 'إعادة تعيين كلمة المرور — امتياز | Reset your Emtyaz password',
        text: `إعادة تعيين كلمة المرور / Reset your password:\n${url}`,
        html: buildAuthEmailHtml({
          titleAr: 'إعادة تعيين كلمة المرور',
          titleEn: 'Reset your password',
          bodyAr: 'تلقينا طلباً لإعادة تعيين كلمة المرور الخاصة بحسابك في منصة امتياز.',
          bodyEn: 'We received a request to reset the password for your Emtyaz account.',
          ctaAr: 'تعيين كلمة مرور جديدة',
          ctaEn: 'Reset Password',
          url,
        }),
      });
    },
  },
  emailVerification: {
    sendOnSignUp: true,
    sendOnSignIn: false,
    autoSignInAfterVerification: true,
    sendVerificationEmail: async ({ user, url }) => {
      if (isSyntheticEmail(user.email)) return;
      await sendResendEmail({
        to: user.email,
        subject: 'تأكيد البريد الإلكتروني — امتياز | Verify your Emtyaz email',
        text: `تأكيد البريد الإلكتروني / Verify your email:\n${url}`,
        html: buildAuthEmailHtml({
          titleAr: 'تأكيد البريد الإلكتروني',
          titleEn: 'Verify your email address',
          bodyAr: 'شكراً لانضمامك إلى منصة امتياز. يرجى تأكيد بريدك الإلكتروني عبر الرابط التالي:',
          bodyEn: 'Thanks for joining Emtyaz. Please verify your email address using the button below:',
          ctaAr: 'تأكيد البريد الإلكتروني',
          ctaEn: 'Verify Email',
          url,
        }),
      });
    },
  },
  plugins: [
    phoneNumber({
      // Phone is the login identifier; passwords are always required.
      sendOTP: async () => {},
      requireVerification: false,
    }),
  ],
  ...(config.env.GOOGLE_CLIENT_ID && config.env.GOOGLE_CLIENT_SECRET
    ? {
        socialProviders: {
          google: {
            clientId: config.env.GOOGLE_CLIENT_ID,
            clientSecret: config.env.GOOGLE_CLIENT_SECRET,
          },
        },
      }
    : {}),
  account: {
    accountLinking: {
      enabled: true,
      trustedProviders: ['google'],
    },
  },
  session: {
    expiresIn: 60 * 60 * 24 * 30, // 30 days session for student convenience
    updateAge: 60 * 60 * 24, // Extend every 24 hours
    cookieCache: {
      enabled: true,
      maxAge: 5 * 60, // 5 minute cache to reduce DB hits
    },
  },
  user: {
    additionalFields: {
      role: { type: 'string', defaultValue: 'STUDENT', input: true },
      country: { type: 'string', defaultValue: 'OM', input: true },
      courseFocus: { type: 'string', defaultValue: 'ACADEMIC', input: true },
      phoneNumber: { type: 'string', required: false, input: true },
      gradeId: { type: 'string', required: false, input: true },
      subjectCategoryId: { type: 'string', required: false, input: true },
      landingSlug: { type: 'string', required: false, input: false },
      isActive: { type: 'boolean', defaultValue: true, input: false },
      mustChangePassword: { type: 'boolean', defaultValue: false, input: false },
      monitoringCode: { type: 'string', required: false, input: true },
    },
  },
});

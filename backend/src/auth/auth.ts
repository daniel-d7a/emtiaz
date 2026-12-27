import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { phoneNumber } from 'better-auth/plugins';
import { eq } from 'drizzle-orm';
import { db } from '../db';
import * as schema from '../db/schema';
import { isSyntheticEmail, sendResendEmail } from '../modules/notifications/resend-email.sender';
import { config } from '../config/env';
import { IMPERSONATION_TTL_MS } from './impersonation-context';

const EMAIL_LOGO_CID = 'emtyaz-logo';
let cachedLogoBuffer: Buffer | null | undefined;

function getEmailLogoBuffer(): Buffer | null {
  if (cachedLogoBuffer !== undefined) return cachedLogoBuffer;
  const candidates = [
    resolve(process.cwd(), 'assets/logo.png'),
    resolve(__dirname, '../../assets/logo.png'),
    resolve(__dirname, '../../../assets/logo.png'),
  ];
  for (const p of candidates) {
    try {
      cachedLogoBuffer = readFileSync(p);
      return cachedLogoBuffer;
    } catch {
      // try next path
    }
  }
  cachedLogoBuffer = null;
  return null;
}

function getEmailLogoAttachments() {
  const buf = getEmailLogoBuffer();
  return buf ? [{ filename: 'logo.png', content: buf, contentId: EMAIL_LOGO_CID }] : undefined;
}

function buildAuthEmailHtml(opts: {
  titleAr: string;
  titleEn: string;
  bodyAr: string;
  bodyEn: string;
  ctaAr: string;
  ctaEn: string;
  url: string;
}): string {
  const logoSrc = getEmailLogoBuffer()
    ? `cid:${EMAIL_LOGO_CID}`
    : 'https://emtyazapp.com/web-app-manifest-512x512.png';
  const arFont = "'Parastoo','Cairo','Noto Sans Arabic','Geeza Pro','Segoe UI',Tahoma,Arial,sans-serif";
  const enFont = "'DM Sans','Segoe UI',Arial,sans-serif";

  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700&family=DM+Sans:wght@400;600;700&family=Parastoo:wght@400;600;700&display=swap" />
  <style>
    @import url('https://fonts.googleapis.com/css2?family=Cairo:wght@400;600;700&family=DM+Sans:wght@400;600;700&family=Parastoo:wght@400;600;700&display=swap');
  </style>
</head>
<body style="margin:0;padding:0;background-color:#FAF8F5;color:#1C1917;font-family:${arFont};">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#FAF8F5;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:560px;background-color:#FFFFFF;border:1px solid #E7E5E4;border-radius:20px;overflow:hidden;">
          <!-- Brand Header -->
          <tr>
            <td dir="rtl" align="right" style="padding:24px 28px 20px;border-bottom:1px solid #E7E5E4;text-align:right;">
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" dir="rtl" align="right">
                <tr>
                  <td valign="middle" style="padding-left:12px;">
                    <img src="${logoSrc}" alt="امتياز" width="40" height="40" style="display:block;width:40px;height:40px;border-radius:10px;border:1px solid #E7E5E4;" />
                  </td>
                  <td valign="middle" align="right" style="text-align:right;font-family:${arFont};">
                    <div style="font-size:20px;font-weight:700;line-height:1.2;color:#134E4A;">امتياز<span style="color:#EA580C;">.</span></div>
                    <div style="font-size:12px;font-weight:600;color:#57534E;font-family:${enFont};letter-spacing:0.02em;">Emtyaz</div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Arabic Section (RTL, right-aligned) -->
          <tr>
            <td dir="rtl" align="right" style="padding:28px 28px 24px;text-align:right;font-family:${arFont};">
              <h1 dir="rtl" align="right" style="margin:0 0 10px;font-size:22px;font-weight:700;line-height:1.35;color:#1C1917;text-align:right;font-family:${arFont};">${opts.titleAr}</h1>
              <p dir="rtl" align="right" style="margin:0 0 22px;font-size:16px;font-weight:400;line-height:1.75;color:#57534E;text-align:right;font-family:${arFont};">${opts.bodyAr}</p>
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" dir="rtl" align="right">
                <tr>
                  <td align="center" bgcolor="#0F766E" style="border-radius:12px;background-color:#0F766E;">
                    <a href="${opts.url}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:13px 26px;font-size:16px;font-weight:700;line-height:1.2;color:#FFFFFF;text-decoration:none;font-family:${arFont};">${opts.ctaAr}</a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Divider -->
          <tr>
            <td style="padding:0 28px;">
              <div style="height:1px;background-color:#E7E5E4;line-height:1px;font-size:1px;">&nbsp;</div>
            </td>
          </tr>

          <!-- English Section (LTR, left-aligned) -->
          <tr>
            <td dir="ltr" align="left" style="padding:24px 28px 28px;text-align:left;font-family:${enFont};">
              <h2 dir="ltr" align="left" style="margin:0 0 8px;font-size:18px;font-weight:700;line-height:1.35;color:#1C1917;text-align:left;font-family:${enFont};">${opts.titleEn}</h2>
              <p dir="ltr" align="left" style="margin:0 0 18px;font-size:15px;font-weight:400;line-height:1.65;color:#57534E;text-align:left;font-family:${enFont};">${opts.bodyEn}</p>
              <table role="presentation" cellpadding="0" cellspacing="0" border="0" dir="ltr" align="left">
                <tr>
                  <td align="center" bgcolor="#0F766E" style="border-radius:12px;background-color:#0F766E;">
                    <a href="${opts.url}" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:12px 22px;font-size:14px;font-weight:700;line-height:1.2;color:#FFFFFF;text-decoration:none;font-family:${enFont};">${opts.ctaEn}</a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Footer -->
          <tr>
            <td dir="rtl" align="right" style="padding:16px 28px 20px;background-color:#FAF8F5;border-top:1px solid #E7E5E4;text-align:right;font-family:${arFont};">
              <p dir="rtl" align="right" style="margin:0 0 6px;font-size:12px;line-height:1.6;color:#57534E;text-align:right;">
                إذا لم يعمل الزر، انسخ الرابط التالي إلى المتصفح:
              </p>
              <p dir="ltr" align="left" style="margin:0 0 10px;font-size:11px;line-height:1.5;color:#0F766E;word-break:break-all;text-align:left;font-family:${enFont};">
                <a href="${opts.url}" style="color:#0F766E;text-decoration:underline;">${opts.url}</a>
              </p>
              <p dir="ltr" align="left" style="margin:0;font-size:12px;line-height:1.5;color:#57534E;text-align:left;font-family:${enFont};">
                <a href="https://emtyazapp.com" style="color:#134E4A;font-weight:600;text-decoration:none;">emtyazapp.com</a> · <a href="mailto:support@emtyazapp.com" style="color:#57534E;text-decoration:none;">support@emtyazapp.com</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

const authErrorOrigin = (config.trustedOrigins[0] ?? config.publicBaseUrl).replace(/\/$/, '');

export const auth = betterAuth({
  baseURL: config.env.BETTER_AUTH_URL,
  onAPIError: {
    errorURL: `${authErrorOrigin}/login`,
  },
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
      '/request-password-reset': { window: 900, max: 3 },
      '/send-verification-email': { window: 900, max: 3 },
      '/reset-password': { window: 900, max: 5 },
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
        attachments: getEmailLogoAttachments(),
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
        attachments: getEmailLogoAttachments(),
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
    additionalFields: {
      impersonatedBy: { type: 'string', required: false, input: false },
      impersonatorSessionId: { type: 'string', required: false, input: false },
    },
  },
  databaseHooks: {
    session: {
      update: {
        before: async (data, ctx) => {
          const currentSession = (ctx?.context as any)?.session?.session as
            | {
                impersonatedBy?: string | null;
                createdAt?: Date | string;
                expiresAt?: Date | string;
              }
            | undefined;
          if (currentSession?.impersonatedBy) {
            const createdAtMs = currentSession.createdAt
              ? new Date(currentSession.createdAt).getTime()
              : Date.now();
            const hardCapMs = createdAtMs + IMPERSONATION_TTL_MS;
            const existingExpiresAtMs = currentSession.expiresAt
              ? Math.min(new Date(currentSession.expiresAt).getTime(), hardCapMs)
              : hardCapMs;
            const incomingExpiresAtMs = data.expiresAt
              ? new Date(data.expiresAt).getTime()
              : existingExpiresAtMs;
            const clampedExpiresAt = new Date(
              Math.min(incomingExpiresAtMs, existingExpiresAtMs),
            );
            return {
              data: {
                ...data,
                expiresAt: clampedExpiresAt,
              },
            };
          }
          return { data };
        },
      },
      delete: {
        after: async (session) => {
          const record = session as { id?: string; impersonatedBy?: string | null };
          if (record?.id && !record.impersonatedBy) {
            await db
              .delete(schema.sessions)
              .where(eq(schema.sessions.impersonatorSessionId, record.id));
          }
        },
      },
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

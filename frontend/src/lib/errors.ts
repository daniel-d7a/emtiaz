import { z } from 'zod';
import { translate, type Lang } from './i18n';

function currentLang(explicit?: Lang): Lang {
  if (explicit) return explicit;
  if (typeof document !== 'undefined') {
    if (document.documentElement.lang === 'en') return 'en';
    if (document.documentElement.lang === 'ar') return 'ar';
  }
  return 'ar';
}

const EXACT_MESSAGES: Record<string, { ar: string; en: string }> = {
  // Auth & Better Auth
  'invalid email or password': {
    ar: 'البريد الإلكتروني أو كلمة المرور غير صحيحة',
    en: 'Invalid email or password',
  },
  'invalid password': {
    ar: 'كلمة المرور غير صحيحة',
    en: 'Invalid password',
  },
  'invalid phone number or password': {
    ar: 'رقم الهاتف أو كلمة المرور غير صحيحة',
    en: 'Invalid phone number or password',
  },
  'user already exists': {
    ar: 'هذا الحساب مسجل بالفعل',
    en: 'An account with these details already exists',
  },
  'user already exists. use another email.': {
    ar: 'البريد الإلكتروني مسجل بالفعل. استخدم بريداً آخر.',
    en: 'Email is already registered. Please use another email.',
  },
  'email not verified': {
    ar: 'البريد الإلكتروني غير مؤكد',
    en: 'Email is not verified',
  },
  'invalid token': {
    ar: 'الرابط غير صالح أو منتهي الصلاحية',
    en: 'Invalid or expired link',
  },
  'token expired': {
    ar: 'انتهت صلاحية الرابط',
    en: 'Link has expired',
  },
  'invalid, expired, or already used claim token': {
    ar: 'رابط تفعيل الحساب غير صالح أو منتهي الصلاحية أو تم استخدامه بالفعل',
    en: 'This claim link is invalid, expired, or has already been used',
  },
  'account not found': {
    ar: 'الحساب غير موجود',
    en: 'Account not found',
  },
  'account suspended': {
    ar: 'هذا الحساب موقوف حالياً',
    en: 'This account is currently suspended',
  },
  'invalid origin': {
    ar: 'طلب غير مصرح به من هذا النطاق',
    en: 'Invalid request origin',
  },
  'login failed': {
    ar: 'فشل تسجيل الدخول',
    en: 'Login failed',
  },
  'failed to reset password': {
    ar: 'تعذر إعادة تعيين كلمة المرور',
    en: 'Failed to reset password',
  },
  'password is too short': {
    ar: 'كلمة المرور قصيرة جداً (8 أحرف على الأقل)',
    en: 'Password is too short (minimum 8 characters)',
  },
  'password too short': {
    ar: 'كلمة المرور قصيرة جداً (8 أحرف على الأقل)',
    en: 'Password is too short (minimum 8 characters)',
  },
  unauthorized: {
    ar: 'يرجى تسجيل الدخول للمتابعة',
    en: 'Please sign in to continue',
  },
  forbidden: {
    ar: 'ليس لديك صلاحية تنفيذ هذا الإجراء',
    en: 'You do not have permission to perform this action',
  },
  'not found': {
    ar: 'العنصر المطلوب غير موجود',
    en: 'Requested item was not found',
  },
  'too many requests': {
    ar: 'محاولات كثيرة جداً، يرجى الانتظار قليلاً ثم المحاولة مجدداً',
    en: 'Too many requests, please wait a moment and try again',
  },
  'too many requests. please try again later.': {
    ar: 'محاولات كثيرة جداً، يرجى الانتظار قليلاً ثم المحاولة مجدداً',
    en: 'Too many requests, please wait a moment and try again',
  },

  // Teacher impersonation
  'cannot change password while impersonating': {
    ar: 'لا يمكن تغيير كلمة المرور أثناء الدخول بحساب معلم',
    en: 'Cannot change password while impersonating',
  },
  'action not allowed while impersonating': {
    ar: 'هذا الإجراء غير مسموح به أثناء الدخول بحساب معلم',
    en: 'Action not allowed while impersonating',
  },
  'only teacher accounts can be impersonated': {
    ar: 'يمكن الدخول بحسابات المعلمين فقط',
    en: 'Only teacher accounts can be impersonated',
  },
  'cannot impersonate a suspended teacher': {
    ar: 'لا يمكن الدخول بحساب معلم موقوف',
    en: 'Cannot impersonate a suspended teacher',
  },
  'nested impersonation is not allowed': {
    ar: 'لا يمكن بدء دخول بحساب معلم أثناء جلسة دخول حالية',
    en: 'Nested impersonation is not allowed',
  },
  'impersonator session invalid': {
    ar: 'انتهت صلاحية جلسة المشرف، يرجى تسجيل الدخول مجدداً',
    en: 'Admin session is no longer valid. Please sign in again.',
  },
  'not impersonating': {
    ar: 'لا توجد جلسة دخول بحساب معلم نشطة حالياً',
    en: 'Not currently impersonating a teacher',
  },

  // Group join & entry codes
  'invalid group code': {
    ar: 'رمز المجموعة غير صحيح',
    en: 'Invalid group code',
  },
  'course or teacher not available': {
    ar: 'المقرر أو المعلم غير متاح حالياً',
    en: 'Course or teacher is not available',
  },
  'group is inactive': {
    ar: 'هذه المجموعة غير نشطة حالياً',
    en: 'This group is currently inactive',
  },
  'entry code is required': {
    ar: 'يرجى إدخال رمز الدخول',
    en: 'Entry code is required',
  },
  'invalid entry code': {
    ar: 'رمز الدخول غير صحيح',
    en: 'Invalid entry code',
  },
  'entry code is used up': {
    ar: 'تم استنفاد عدد مرات استخدام رمز الدخول',
    en: 'This entry code has reached its usage limit',
  },
  'already enrolled': {
    ar: 'أنت مسجل في هذه المجموعة بالفعل',
    en: 'You are already enrolled in this group',
  },

  // Live sessions & Google Meet
  'live session not found': {
    ar: 'الحصة المباشرة غير موجودة',
    en: 'Live session not found',
  },
  'not your live session': {
    ar: 'ليست لديك صلاحية تعديل هذه الحصة المباشرة',
    en: 'Not your live session',
  },
  'live session is unavailable': {
    ar: 'الحصة المباشرة غير متاحة حالياً',
    en: 'Live session is unavailable',
  },
  'not enrolled in this group': {
    ar: 'أنت غير مسجل في هذه المجموعة',
    en: 'Not enrolled in this group',
  },
  'lesson not found in course': {
    ar: 'الدرس المحدد غير موجود في هذا المقرر',
    en: 'Lesson not found in course',
  },
  'endsat must be after startsat': {
    ar: 'يجب أن يكون وقت الانتهاء بعد وقت البدء',
    en: 'End time must be after start time',
  },
  'must be a valid iana timezone': {
    ar: 'المنطقة الزمنية غير صالحة',
    en: 'Must be a valid IANA timezone',
  },
  'must be a valid https:// url': {
    ar: 'يجب إدخال رابط صحيح يبدأ بـ https://',
    en: 'Must be a valid https:// URL',
  },
  'must be a valid email': {
    ar: 'يرجى إدخال بريد إلكتروني صحيح',
    en: 'Must be a valid email',
  },
  feature_locked: {
    ar: 'هذه الميزة غير متاحة في باقتك الحالية، يرجى الترقية للمتابعة',
    en: 'This feature is not included in your current plan. Please upgrade to continue.',
  },
  plan_limit_reached: {
    ar: 'وصلت إلى الحد الأقصى المسموح به في باقتك الحالية',
    en: 'You have reached the limit for your current plan.',
  },
  'platform google account is not connected. please ask an administrator to connect google meet in settings.': {
    ar: 'حساب Google الخاص بالمنصة غير متصل. يرجى الطلب من المشرف ربط Google Meet من الإعدادات.',
    en: 'Platform Google account is not connected. Please ask an administrator to connect Google Meet in Settings.',
  },
  'platform google account is not connected': {
    ar: 'حساب Google الخاص بالمنصة غير متصل',
    en: 'Platform Google account is not connected',
  },
  'platform google account needs reconnection': {
    ar: 'يحتاج حساب Google الخاص بالمنصة إلى إعادة ربط من الإعدادات',
    en: 'Platform Google account needs reconnection',
  },
  'a valid email address is required for google calendar invites. please add your google calendar email in your profile settings.': {
    ar: 'مطلوب بريد إلكتروني صحيح لإرسال دعوات Google Calendar. يرجى إضافة بريد Google Calendar في إعدادات ملفك الشخصي.',
    en: 'A valid email address is required for Google Calendar invites. Please add your Google Calendar email in your profile settings.',
  },
  'a valid email address is required for google calendar invites. please set your google calendar email in your profile.': {
    ar: 'مطلوب بريد إلكتروني صحيح لإرسال دعوات Google Calendar. يرجى تعيين بريد Google Calendar في ملفك الشخصي.',
    en: 'A valid email address is required for Google Calendar invites. Please set your Google Calendar email in your profile.',
  },
  'google oauth is not configured': {
    ar: 'إعدادات Google OAuth غير مهيأة على الخادم',
    en: 'Google OAuth is not configured',
  },
  'google oauth is not configured (missing google_client_id / google_client_secret)': {
    ar: 'إعدادات Google OAuth غير مكتملة على الخادم',
    en: 'Google OAuth is not configured (missing GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET)',
  },
  'missing oauth state parameter': {
    ar: 'معامل حالة المصادقة مفقود',
    en: 'Missing OAuth state parameter',
  },
  'invalid or expired oauth state': {
    ar: 'رابط المصادقة غير صالح أو منتهي الصلاحية',
    en: 'Invalid or expired OAuth state',
  },
  'missing oauth authorization code': {
    ar: 'رمز التفويض من Google مفقود',
    en: 'Missing OAuth authorization code',
  },
  'google did not return a refresh token. please disconnect and reconnect with consent.': {
    ar: 'لم يُرجع Google رمز التحديث. يرجى فصل الحساب وإعادة ربطه مع منح الموافقة.',
    en: 'Google did not return a refresh token. Please disconnect and reconnect with consent.',
  },
  'google account info did not include an email address': {
    ar: 'لم تتضمن بيانات حساب Google بريداً إلكترونياً',
    en: 'Google account info did not include an email address',
  },

  // Promo, referral & gift codes
  'code is required': {
    ar: 'يرجى إدخال الرمز',
    en: 'Code is required',
  },
  'invalid or inactive promo code': {
    ar: 'رمز العرض غير صحيح أو غير نشط',
    en: 'Invalid or inactive promo code',
  },
  'promo code has expired': {
    ar: 'انتهت صلاحية رمز العرض',
    en: 'Promo code has expired',
  },
  'promo code has reached maximum uses': {
    ar: 'تم استنفاد الحد الأقصى لاستخدام رمز العرض',
    en: 'Promo code has reached maximum uses',
  },
  'you have already redeemed this promo code': {
    ar: 'لقد استخدمت رمز العرض هذا من قبل',
    en: 'You have already redeemed this promo code',
  },
  'invalid or inactive promo or referral code': {
    ar: 'الرمز غير صحيح أو غير نشط',
    en: 'Invalid or inactive promo or referral code',
  },
  'the referring teacher must have a paid subscription': {
    ar: 'يجب أن يكون لدى المعلم المُحيل اشتراك مدفوع',
    en: 'The referring teacher must have a paid subscription',
  },
  'you cannot redeem your own referral code': {
    ar: 'لا يمكنك استخدام رمز الإحالة الخاص بك',
    en: 'You cannot redeem your own referral code',
  },
  'you can only redeem one referral code in your lifetime': {
    ar: 'يمكنك استخدام رمز إحالة واحد فقط',
    en: 'You can only redeem one referral code',
  },
  'reciprocal referrals are not allowed': {
    ar: 'لا يُسمح بالإحالة المتبادلة بين حسابين',
    en: 'Reciprocal referrals are not allowed',
  },
  'this referral code has reached its maximum limit of 10 referrals': {
    ar: 'وصل رمز الإحالة إلى الحد الأقصى (10 إحالات)',
    en: 'This referral code has reached its maximum limit of 10 referrals',
  },
  'saved gift not found': {
    ar: 'الهدية المحفوظة غير موجودة',
    en: 'Saved gift not found',
  },
  'you are already on a higher plan': {
    ar: 'أنت مشترك بالفعل في باقة أعلى',
    en: 'You are already on a higher plan',
  },
  'you can only apply 1 gift per paid billing cycle': {
    ar: 'يمكنك تفعيل هدية واحدة فقط لكل دورة فوتره مدفوعة',
    en: 'You can only apply 1 gift per paid billing cycle',
  },
  'maximum of 3 saved gifts reached': {
    ar: 'تم الوصول إلى الحد الأقصى للهدايا المحفوظة (3 هدايا)',
    en: 'Maximum of 3 saved gifts reached',
  },
  'failed to redeem code': {
    ar: 'تعذر تفعيل الرمز',
    en: 'Failed to redeem code',
  },
  'failed to activate gift': {
    ar: 'تعذر تفعيل الهدية',
    en: 'Failed to activate gift',
  },
  'failed to delete gift': {
    ar: 'تعذر حذف الهدية',
    en: 'Failed to delete gift',
  },

  // Courses, curriculum & uploads
  'course not found': {
    ar: 'المقرر غير موجود',
    en: 'Course not found',
  },
  'not your course': {
    ar: 'ليس لديك صلاحية تعديل هذا المقرر',
    en: 'You do not own this course',
  },
  'module not found': {
    ar: 'الوحدة غير موجودة',
    en: 'Module not found',
  },
  'module does not belong to this course': {
    ar: 'الوحدة المحددة لا تنتمي إلى هذا المقرر',
    en: 'Module does not belong to this course',
  },
  'cannot delete module containing group extra lessons. move or delete them first.': {
    ar: 'لا يمكن حذف وحدة تحتوي على دروس إضافية للمجموعات. انقلها أو احذفها أولاً.',
    en: 'Cannot delete module containing group extra lessons. Move or delete them first.',
  },
  'group extra lessons must be managed from the group pacing tab': {
    ar: 'يجب إدارة الدروس الإضافية للمجموعة من تبويب جدولة المحتوى داخل المجموعة',
    en: 'Group extra lessons must be managed from the group pacing tab',
  },
  'cannot modify master course lesson from a group endpoint': {
    ar: 'لا يمكن تعديل درس المنهج الأساسي من واجهة المجموعة',
    en: 'Cannot modify master course lesson from a group endpoint',
  },
  'cannot delete master course lesson from a group endpoint': {
    ar: 'لا يمكن حذف درس المنهج الأساسي من واجهة المجموعة',
    en: 'Cannot delete master course lesson from a group endpoint',
  },
  'lesson belongs to another group': {
    ar: 'هذا الدرس تابع لمجموعة أخرى',
    en: 'Lesson belongs to another group',
  },
  'lesson not in this course': {
    ar: 'هذا الدرس غير موجود في هذا المقرر',
    en: 'Lesson not in this course',
  },
  'lesson not found': {
    ar: 'الدرس غير موجود',
    en: 'Lesson not found',
  },
  'failed to copy': {
    ar: 'تعذر النسخ',
    en: 'Failed to copy',
  },

  // Question bank & timed quizzes
  'question bank item not found': {
    ar: 'السؤال غير موجود في بنك الأسئلة',
    en: 'Question bank item not found',
  },
  'not your question bank item': {
    ar: 'ليس لديك صلاحية تعديل هذا السؤال',
    en: 'You do not own this question bank item',
  },
  'no matching questions found in your question bank': {
    ar: 'لا توجد أسئلة مطابقة للتصفية المحددة في بنك الأسئلة',
    en: 'No matching questions found in your question bank',
  },
  'maximum number of attempts reached': {
    ar: 'لقد استنفدت الحد الأقصى لعدد المحاولات المسموح بها',
    en: 'Maximum number of attempts reached',
  },
  'you must start this timed quiz before submitting': {
    ar: 'يجب بدء الاختبار الموقوت قبل إرسال الإجابات',
    en: 'You must start this timed quiz before submitting',
  },
  'quiz time limit has expired': {
    ar: 'انتهى الوقت المحدد للاختبار',
    en: 'Quiz time limit has expired',
  },
  'this quiz attempt has already been submitted': {
    ar: 'تم إرسال هذه المحاولة بالفعل',
    en: 'This quiz attempt has already been submitted',
  },
  'quiz attempt session not found': {
    ar: 'جلسة الاختبار غير موجودة',
    en: 'Quiz attempt session not found',
  },
  'invalid quiz attempt session': {
    ar: 'جلسة الاختبار غير صالحة',
    en: 'Invalid quiz attempt session',
  },

  // Certificates
  'certificate not found': {
    ar: 'الشهادة غير موجودة',
    en: 'Certificate not found',
  },
  'not your certificate': {
    ar: 'ليست لديك صلاحية تعديل هذه الشهادة',
    en: 'You do not own this certificate',
  },
  'at least one studentid is required': {
    ar: 'يرجى اختيار طالب واحد على الأقل',
    en: 'Please select at least one student',
  },
  'one or more students are not enrolled in this group': {
    ar: 'بعض الطلبة المختارين غير مسجلين في هذه المجموعة',
    en: 'One or more selected students are not enrolled in this group',
  },
  'group not found': {
    ar: 'المجموعة غير موجودة',
    en: 'Group not found',
  },
  'not your group': {
    ar: 'ليس لديك صلاحية الوصول إلى هذه المجموعة',
    en: 'You do not own this group',
  },

  // Network & generic
  'failed to fetch': {
    ar: 'تعذر الاتصال بالخادم، تحقق من الإنترنت وحاول مجدداً',
    en: 'Could not reach the server. Check your connection and try again.',
  },
  networkerror: {
    ar: 'تعذر الاتصال بالخادم، تحقق من الإنترنت وحاول مجدداً',
    en: 'Network error. Check your connection and try again.',
  },
  error: {
    ar: 'حدث خطأ، يرجى المحاولة مجدداً',
    en: 'An error occurred, please try again.',
  },
};

export function localizeError(errorOrMessage: unknown, explicitLang?: Lang): string {
  const lang = currentLang(explicitLang);
  const raw =
    errorOrMessage instanceof Error
      ? errorOrMessage.message
      : typeof errorOrMessage === 'string'
        ? errorOrMessage
        : '';

  const trimmed = raw.trim();
  if (!trimmed) {
    return translate('errorOccurred', lang);
  }

  const key = trimmed.toLowerCase();
  const exact = EXACT_MESSAGES[key];
  if (exact) return exact[lang];

  if (key.startsWith('upload failed')) {
    return lang === 'ar' ? 'فشل رفع الملف، يرجى المحاولة مجدداً' : 'File upload failed, please try again';
  }
  if (key.startsWith('too many requests')) {
    return EXACT_MESSAGES['too many requests'][lang];
  }
  if (key.startsWith('request failed (401)')) {
    return EXACT_MESSAGES.unauthorized[lang];
  }
  if (key.startsWith('request failed (403)')) {
    return EXACT_MESSAGES.forbidden[lang];
  }
  if (key.startsWith('request failed (404)')) {
    return EXACT_MESSAGES['not found'][lang];
  }
  if (key.startsWith('request failed (429)')) {
    return EXACT_MESSAGES['too many requests'][lang];
  }
  if (/^request failed \(\d+\)$/.test(key)) {
    return translate('errorOccurred', lang);
  }

  return trimmed;
}

export function installZodErrorMap(): void {
  z.config({
    customError: (issue) => {
      const lang = currentLang();
      if (issue.code === 'invalid_type') {
        if (issue.input === undefined || issue.input === null) {
          return { message: translate('requiredField', lang) };
        }
      }
      if (issue.code === 'too_small') {
        if (issue.origin === 'string' && issue.minimum <= 1) {
          return { message: translate('requiredField', lang) };
        }
        if (issue.origin === 'string' && issue.minimum >= 8) {
          return { message: translate('passwordMin', lang) };
        }
        return {
          message:
            lang === 'ar'
              ? `القيمة يجب أن تكون ${issue.minimum} على الأقل`
              : `Must be at least ${issue.minimum}`,
        };
      }
      if (issue.code === 'too_big') {
        return {
          message:
            lang === 'ar'
              ? `القيمة يجب ألا تتجاوز ${issue.maximum}`
              : `Must be at most ${issue.maximum}`,
        };
      }
      if (issue.code === 'invalid_format') {
        if (issue.format === 'email') {
          return { message: translate('emailInvalid', lang) };
        }
        if (issue.format === 'url') {
          return { message: translate('invalidUrl', lang) };
        }
      }
      if (issue.code === 'custom' && !issue.message) {
        return { message: translate('requiredField', lang) };
      }
      return undefined;
    },
  });
}

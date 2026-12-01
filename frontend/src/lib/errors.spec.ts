import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { installZodErrorMap, localizeError } from './errors';
import { translate } from './i18n';

describe('localizeError', () => {
  it('translates known auth and domain errors into Arabic and English', () => {
    expect(localizeError(new Error('Invalid email or password'), 'ar')).toBe(
      'البريد الإلكتروني أو كلمة المرور غير صحيحة',
    );
    expect(localizeError(new Error('Invalid email or password'), 'en')).toBe(
      'Invalid email or password',
    );
    expect(localizeError('Promo code has expired', 'ar')).toBe('انتهت صلاحية رمز العرض');
    expect(localizeError('Upload failed: 500', 'ar')).toBe(
      'فشل رفع الملف، يرجى المحاولة مجدداً',
    );
  });

  it('falls back to translated generic error when empty', () => {
    expect(localizeError('', 'ar')).toBe(translate('errorOccurred', 'ar'));
    expect(localizeError('', 'en')).toBe(translate('errorOccurred', 'en'));
  });
});

describe('installZodErrorMap', () => {
  it('localizes default Zod form validation errors into Arabic', () => {
    document.documentElement.lang = 'ar';
    installZodErrorMap();

    const schema = z.object({
      name: z.string().min(1),
      email: z.string().email(),
      password: z.string().min(8),
    });

    const parsed = schema.safeParse({ name: '', email: 'bad', password: '123' });
    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      const messages = parsed.error.issues.map((i) => i.message);
      expect(messages).toContain(translate('requiredField', 'ar'));
      expect(messages).toContain(translate('emailInvalid', 'ar'));
      expect(messages).toContain(translate('passwordMin', 'ar'));
    }
  });
});

import { Link } from '@tanstack/react-router';
import { useLang } from '../../lib/i18n';

export function LegalTermsNotice() {
  const { t } = useLang();

  return (
    <p className="text-center text-xs text-ink-soft">
      {t('byRegisteringAgree')}{' '}
      <Link to="/terms" target="_blank" className="font-semibold text-primary underline">
        {t('termsOfService')}
      </Link>{' '}
      {t('and')}{' '}
      <Link to="/privacy" target="_blank" className="font-semibold text-primary underline">
        {t('privacyPolicy')}
      </Link>
    </p>
  );
}

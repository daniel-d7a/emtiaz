import { useLang } from '../../lib/i18n';
import { Button, ErrorBox, Input } from '../../components/ui';
import { GoogleSignInSection } from '../../components/GoogleSignInButton';
import { LegalTermsNotice } from './LegalTermsNotice';

export function Step1AccountForm({
  currentRoleLabel,
  isTeacher,
  name,
  onNameChange,
  email,
  onEmailChange,
  password,
  onPasswordChange,
  error,
  busy,
  onSubmit,
}: {
  currentRoleLabel: string;
  isTeacher: boolean;
  name: string;
  onNameChange: (value: string) => void;
  email: string;
  onEmailChange: (value: string) => void;
  password: string;
  onPasswordChange: (value: string) => void;
  error: Error | null;
  busy: boolean;
  onSubmit: () => void;
}) {
  const { t } = useLang();

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <h1 className="text-xl font-bold">
        {currentRoleLabel} — {t('wizardStep1Title')}
      </h1>
      <Input
        label={t('name')}
        value={name}
        onChange={(e) => onNameChange(e.target.value)}
        required
      />
      <Input
        label={isTeacher ? t('email') : t('emailOptional')}
        value={email}
        onChange={(e) => onEmailChange(e.target.value)}
        type="email"
        required={isTeacher}
        dir="ltr"
      />
      <Input
        label={t('password')}
        value={password}
        onChange={(e) => onPasswordChange(e.target.value)}
        type="password"
        required
        minLength={8}
      />
      {error && <ErrorBox error={error} />}
      <Button type="submit" disabled={busy}>
        {busy ? t('checkingAvailability') : t('next')}
      </Button>
      <GoogleSignInSection />
      <LegalTermsNotice />
    </form>
  );
}

import { CheckCircle2, Sparkles } from 'lucide-react';
import { useLang } from '../../lib/i18n';
import { Badge, Button } from '../../components/ui';

export function Step4Welcome({
  currentRoleLabel,
  name,
  isTeacher,
  isParent,
  onEnterDashboard,
}: {
  currentRoleLabel: string;
  name: string;
  isTeacher: boolean;
  isParent: boolean;
  onEnterDashboard: () => void;
}) {
  const { t } = useLang();

  return (
    <div className="flex flex-col items-center gap-4 py-4 text-center" data-testid="wizard-step-4">
      <div className="flex h-16 w-16 items-center justify-center rounded-full bg-primary-light text-primary">
        <CheckCircle2 size={36} />
      </div>
      <Badge tone="primary">
        <Sparkles size={14} className="inline me-1" />
        {currentRoleLabel}
      </Badge>
      <h1 className="text-2xl font-bold">
        {t('welcome')} {name}!
      </h1>
      <p className="text-base font-semibold text-ink">{t('wizardStep4Title')}</p>
      <p className="text-sm text-ink-soft">
        {isTeacher
          ? t('congratsTeacherSummary')
          : isParent
            ? t('congratsParentSummary')
            : t('congratsStudentSummary')}
      </p>
      <Button type="button" onClick={onEnterDashboard} className="w-full">
        {t('enterDashboard')}
      </Button>
    </div>
  );
}

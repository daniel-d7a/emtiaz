import { localizeName, useLang } from '../../lib/i18n';
import { getCountryMeta } from '../../lib/phone';
import { Button, ErrorBox, Input, Select } from '../../components/ui';
import type { CategoryItem, Country, CourseType, GradeItem } from '../../lib/api';
import { LegalTermsNotice } from './LegalTermsNotice';

type Step3RoleDetailsFormProps = {
  isTeacher: boolean;
  isParent: boolean;
  isStudent: boolean;
  country: Country;
  categories: CategoryItem[];
  grades: GradeItem[];
  courseFocus: CourseType;
  onCourseFocusChange: (focus: CourseType) => void;
  selectedGradeIds: string[];
  onToggleGrade: (gradeId: string) => void;
  customGrade: string;
  onCustomGradeChange: (value: string) => void;
  academicSubject: string;
  onAcademicSubjectChange: (value: string) => void;
  selectedTrack: string;
  onSelectedTrackChange: (value: string) => void;
  customTrack: string;
  onCustomTrackChange: (value: string) => void;
  studentGradeId: string;
  onStudentGradeIdChange: (value: string) => void;
  joinCodeInput: string;
  onJoinCodeInputChange: (value: string) => void;
  entryCodeInput: string;
  onEntryCodeInputChange: (value: string) => void;
  studentPhoneOrCode: string;
  onStudentPhoneOrCodeChange: (value: string) => void;
  error: Error | null;
  busy: boolean;
  onPrevious: () => void;
  onSubmit: () => void;
};

export function Step3RoleDetailsForm({
  isTeacher,
  isParent,
  isStudent,
  country,
  categories,
  grades,
  courseFocus,
  onCourseFocusChange,
  selectedGradeIds,
  onToggleGrade,
  customGrade,
  onCustomGradeChange,
  academicSubject,
  onAcademicSubjectChange,
  selectedTrack,
  onSelectedTrackChange,
  customTrack,
  onCustomTrackChange,
  studentGradeId,
  onStudentGradeIdChange,
  joinCodeInput,
  onJoinCodeInputChange,
  entryCodeInput,
  onEntryCodeInputChange,
  studentPhoneOrCode,
  onStudentPhoneOrCodeChange,
  error,
  busy,
  onPrevious,
  onSubmit,
}: Step3RoleDetailsFormProps) {
  const { t, lang } = useLang();

  return (
    <form
      className="flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        onSubmit();
      }}
    >
      <h1 className="text-xl font-bold">
        {isTeacher
          ? t('wizardStep3TeacherTitle')
          : isParent
            ? t('wizardStep3ParentTitle')
            : t('wizardStep3StudentTitle')}
      </h1>

      {isTeacher && (
        <>
          <div>
            <span className="mb-1.5 block text-sm font-medium text-ink">
              {t('courseFocus')}
            </span>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => onCourseFocusChange('ACADEMIC')}
                className={`rounded-xl border p-3 text-start text-sm font-bold transition-colors ${
                  courseFocus === 'ACADEMIC'
                    ? 'border-primary bg-primary-light text-primary-dark'
                    : 'border-line bg-surface text-ink-soft hover:border-primary/50'
                }`}
              >
                {t('academicFocus')}
              </button>
              <button
                type="button"
                onClick={() => onCourseFocusChange('GENERAL')}
                className={`rounded-xl border p-3 text-start text-sm font-bold transition-colors ${
                  courseFocus === 'GENERAL'
                    ? 'border-primary bg-primary-light text-primary-dark'
                    : 'border-line bg-surface text-ink-soft hover:border-primary/50'
                }`}
              >
                {t('generalFocus')}
              </button>
            </div>
          </div>

          {courseFocus === 'ACADEMIC' ? (
            <>
              <div>
                <span className="mb-1.5 block text-sm font-medium text-ink">
                  {t('selectYourGrades')} ({lang === 'ar' ? getCountryMeta(country).nameAr : getCountryMeta(country).nameEn})
                </span>
                <div className="grid max-h-48 grid-cols-2 gap-1.5 overflow-y-auto rounded-xl border border-line bg-background p-2">
                  {grades.map((g) => {
                    const checked = selectedGradeIds.includes(g.id);
                    return (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => onToggleGrade(g.id)}
                        className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-start text-xs font-semibold transition-colors ${
                          checked
                            ? 'border-primary bg-primary text-white'
                            : 'border-line bg-surface text-ink hover:border-primary'
                        }`}
                      >
                        <span>{localizeName(g, lang)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
              <Input
                label={t('customGradePlaceholder')}
                value={customGrade}
                onChange={(e) => onCustomGradeChange(e.target.value)}
                placeholder={t('customGradePlaceholder')}
              />
              <Input
                label={t('subject')}
                value={academicSubject}
                onChange={(e) => onAcademicSubjectChange(e.target.value)}
                placeholder={t('academicSubjectPlaceholder')}
              />
            </>
          ) : (
            <>
              <Select
                label={t('selectGeneralTrack')}
                value={selectedTrack}
                onChange={(e) => onSelectedTrackChange(e.target.value)}
              >
                <option value="">{t('choose')}</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.nameEn || c.name}>
                    {localizeName(c, lang)}
                  </option>
                ))}
              </Select>
              <Input
                label={t('customTrackPlaceholder')}
                value={customTrack}
                onChange={(e) => onCustomTrackChange(e.target.value)}
                placeholder={t('customTrackPlaceholder')}
              />
            </>
          )}
        </>
      )}

      {isStudent && (
        <>
          <Select
            label={t('studentGradeOptional')}
            value={studentGradeId}
            onChange={(e) => onStudentGradeIdChange(e.target.value)}
          >
            <option value="">{t('choose')}</option>
            {grades.map((g) => (
              <option key={g.id} value={g.id}>
                {localizeName(g, lang)}
              </option>
            ))}
          </Select>
          <Input
            label={t('groupJoinCodeOptional')}
            value={joinCodeInput}
            onChange={(e) => onJoinCodeInputChange(e.target.value)}
            placeholder={t('enterCodePlaceholder')}
            dir="ltr"
          />
          {joinCodeInput.trim() && (
            <Input
              label={t('entryCodeOptional')}
              value={entryCodeInput}
              onChange={(e) => onEntryCodeInputChange(e.target.value)}
              placeholder="ENTRY123"
              dir="ltr"
            />
          )}
        </>
      )}

      {isParent && (
        <Input
          label={t('parentChildPhoneOrCodeOptional')}
          value={studentPhoneOrCode}
          onChange={(e) => onStudentPhoneOrCodeChange(e.target.value)}
          placeholder={`${getCountryMeta(country).phonePlaceholder} / ABCD2345`}
          dir="ltr"
        />
      )}

      {error && <ErrorBox error={error} />}
      <div className="flex gap-2">
        <Button
          type="button"
          variant="ghost"
          onClick={onPrevious}
          disabled={busy}
        >
          {t('previous')}
        </Button>
        <Button type="submit" className="flex-1" disabled={busy}>
          {busy ? t('loading') : t('completeRegistration')}
        </Button>
      </div>
      <LegalTermsNotice />
    </form>
  );
}

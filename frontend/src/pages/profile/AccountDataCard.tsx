import { localizeName, useLang } from '../../lib/i18n';
import { Button, Card, ErrorBox, Input, Select } from '../../components/ui';
import { CountrySelect } from '../../components/CountrySelect';
import { getCountryMeta } from '../../lib/phone';
import type { SessionUser } from '../../lib/api';
import type { CategoryItem, Country, CourseType, GradeItem } from '../../../../shared/api';

type AccountDataCardProps = {
  user: SessionUser;
  version: number;
  avatarPreview: string | null;
  avatarErr: Error | null;
  onPickAvatar: (file: File) => void;
  name: string;
  onNameChange: (value: string) => void;
  country: Country;
  onCountryChange: (value: Country) => void;
  phone: string;
  onPhoneChange: (value: string) => void;
  dateOfBirth: string;
  onDateOfBirthChange: (value: string) => void;
  gradeId: string;
  onGradeIdChange: (value: string) => void;
  grades: GradeItem[];
  courseFocus: CourseType;
  onCourseFocusChange: (value: CourseType) => void;
  subject: string;
  onSubjectChange: (value: string) => void;
  subjectName: string | null;
  subjects: CategoryItem[];
  selectedGradeIds: string[];
  onToggleGrade: (id: string) => void;
  customGrades: string[];
  onRemoveCustomGrade: (cg: string) => void;
  customGradeInput: string;
  onCustomGradeInputChange: (value: string) => void;
  onAddCustomGrade: () => void;
  isSaving: boolean;
  saveError: Error | null;
};

export function AccountDataCard({
  user,
  version,
  avatarPreview,
  avatarErr,
  onPickAvatar,
  name,
  onNameChange,
  country,
  onCountryChange,
  phone,
  onPhoneChange,
  dateOfBirth,
  onDateOfBirthChange,
  gradeId,
  onGradeIdChange,
  grades,
  courseFocus,
  onCourseFocusChange,
  subject,
  onSubjectChange,
  subjectName,
  subjects,
  selectedGradeIds,
  onToggleGrade,
  customGrades,
  onRemoveCustomGrade,
  customGradeInput,
  onCustomGradeInputChange,
  onAddCustomGrade,
  isSaving,
  saveError,
}: AccountDataCardProps) {
  const { t, lang } = useLang();

  return (
    <Card>
      <h2 className="mb-4 text-lg font-bold">{t('accountData')}</h2>
      <div className="mb-4 flex items-center gap-4">
        {avatarPreview || user.image ? (
          <img
            src={
              avatarPreview ??
              (/^https?:\/\//i.test(user.image!) ? user.image! : `/api/me/avatar?v=${version}`)
            }
            alt={user.name}
            referrerPolicy="no-referrer"
            className="h-16 w-16 rounded-full border border-line object-cover"
          />
        ) : (
          <div className="flex h-16 w-16 items-center justify-center rounded-full bg-primary/10 text-xl font-bold text-primary">
            {user.name.slice(0, 1)}
          </div>
        )}
        <div>
          <label className="cursor-pointer text-sm font-semibold text-primary hover:underline">
            {isSaving ? '…' : t('uploadFile')}
            <input
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onPickAvatar(f);
              }}
            />
          </label>
          <p className="text-xs text-ink-soft">{t('fileFormats')}</p>
        </div>
      </div>
      {avatarErr && <div className="mb-3"><ErrorBox error={avatarErr} /></div>}
      <p className="mb-4 text-sm text-ink-soft" dir="ltr">{user.email || user.phoneNumber}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        <Input label={t('name')} value={name} onChange={(e) => onNameChange(e.target.value)} />
        <CountrySelect
          label={t('country')}
          value={country}
          onChange={(e) => onCountryChange(e.target.value as Country)}
        />
        <Input
          label={t('phone')}
          value={phone}
          onChange={(e) => onPhoneChange(e.target.value)}
          placeholder={getCountryMeta(country).phonePlaceholder}
          dir="ltr"
        />
        {user.role === 'STUDENT' && (
          <>
            <Input
              label={t('dateOfBirth')}
              type="date"
              max={new Date().toISOString().slice(0, 10)}
              value={dateOfBirth}
              onChange={(e) => onDateOfBirthChange(e.target.value)}
            />
            <Select label={t('gradeOptional')} value={gradeId} onChange={(e) => onGradeIdChange(e.target.value)}>
              <option value="">—</option>
              {grades.map((g) => <option key={g.id} value={g.id}>{localizeName(g, lang)}</option>)}
            </Select>
          </>
        )}
        {user.role === 'TEACHER' && (
          <>
            <Select
              label={t('courseFocus')}
              value={courseFocus}
              onChange={(e) => onCourseFocusChange(e.target.value as CourseType)}
            >
              <option value="ACADEMIC">{t('academicFocus')}</option>
              <option value="GENERAL">{t('generalFocus')}</option>
            </Select>
            <label className="block sm:col-span-2">
              <span className="mb-1 block text-sm font-semibold text-ink-soft">
                {t('specialization')} {subjectName ? `(${subjectName})` : ''}
              </span>
              <input
                className="h-10 w-full rounded-xl border border-line bg-white px-3 outline-none focus:border-primary"
                list="profile-subjects"
                value={subject}
                onChange={(e) => onSubjectChange(e.target.value)}
                placeholder={subjectName ?? t('specialization')}
              />
              <datalist id="profile-subjects">
                {subjects.map((c) => (
                  <option
                    key={c.id}
                    value={localizeName(c, lang)}
                    label={c.nameEn && c.nameAr ? `${c.nameAr} — ${c.nameEn}` : localizeName(c, lang)}
                  />
                ))}
              </datalist>
            </label>
            <div className="sm:col-span-2">
              <span className="mb-2 block text-sm font-semibold text-ink-soft">{t('taughtGrades')}</span>
              <div className="mb-2 flex flex-wrap gap-2">
                {grades.map((g) => {
                  const active = selectedGradeIds.includes(g.id);
                  return (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => onToggleGrade(g.id)}
                      className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
                        active
                          ? 'border-primary bg-primary text-white'
                          : 'border-line bg-white text-ink hover:border-primary'
                      }`}
                    >
                      {localizeName(g, lang)}
                    </button>
                  );
                })}
                {customGrades.map((cg) => (
                  <button
                    key={cg}
                    type="button"
                    onClick={() => onRemoveCustomGrade(cg)}
                    className="rounded-xl border border-primary bg-primary px-3 py-1.5 text-xs font-semibold text-white"
                  >
                    {cg} ×
                  </button>
                ))}
              </div>
              <div className="flex gap-2">
                <input
                  className="h-10 grow rounded-xl border border-line bg-white px-3 text-sm outline-none focus:border-primary"
                  value={customGradeInput}
                  onChange={(e) => onCustomGradeInputChange(e.target.value)}
                  placeholder={t('customGradePlaceholder')}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      onAddCustomGrade();
                    }
                  }}
                />
                <Button type="button" variant="ghost" onClick={onAddCustomGrade} disabled={!customGradeInput.trim()}>
                  {t('add')}
                </Button>
              </div>
            </div>
          </>
        )}
        {saveError && <div className="sm:col-span-2"><ErrorBox error={saveError} /></div>}
      </div>
    </Card>
  );
}

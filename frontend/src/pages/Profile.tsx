import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api, notificationsDispatcherApi, type SessionUser } from '../lib/api';
import { isDemoMode } from '../demo/store';
import { sessionQuery } from '../lib/session';
import { localizeName, useLang } from '../lib/i18n';
import { Button, Card, ErrorBox, Input, Loading, Page } from '../components/ui';
import { normalizeTheme } from '../lib/theme';
import { deleteUploadedObject, uploadFile } from '../lib/upload';
import type { CategoryItem, Country, CourseType, GradeItem, MeResponse, TeacherTheme } from '../../../shared/api';
import { AccountDataCard } from './profile/AccountDataCard';
import { MonitoringCodeCard } from './profile/MonitoringCodeCard';
import { TeacherEntitlementsCard } from './profile/TeacherEntitlementsCard';
import { TeacherLandingCard } from './profile/TeacherLandingCard';
import { TelegramConnectCard } from './profile/TelegramConnectCard';
import { TeacherReviewsCard } from './profile/TeacherReviewsCard';

type TeacherSettingsTab = 'personal' | 'subscription' | 'reviews' | 'public';

const TEACHER_TABS: Array<{ key: TeacherSettingsTab; labelKey: 'tabPersonal' | 'tabSubscription' | 'tabReviews' | 'tabPublicPage' }> = [
  { key: 'personal', labelKey: 'tabPersonal' },
  { key: 'subscription', labelKey: 'tabSubscription' },
  { key: 'reviews', labelKey: 'tabReviews' },
  { key: 'public', labelKey: 'tabPublicPage' },
];

function isValidCalendarEmail(raw: string): boolean {
  const trimmed = raw.trim();
  if (!trimmed) return true;
  const lower = trimmed.toLowerCase();
  if (lower.endsWith('@phone.emtyazapp.com') || lower.endsWith('@phone.emtiaz.om')) {
    return false;
  }
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed) && trimmed.length <= 200;
}

export default function Profile() {
  const { t, lang } = useLang();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery(sessionQuery);
  const { data: me, isPending: mePending } = useQuery({
    queryKey: ['me'],
    queryFn: () => api<MeResponse>('/api/me'),
  });
  const user: SessionUser | null = data?.user ?? null;
  const [version, setVersion] = useState(0);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [avatarErr, setAvatarErr] = useState<Error | null>(null);
  const [bannerFile, setBannerFile] = useState<File | null>(null);
  const [bannerPreview, setBannerPreview] = useState<string | null>(null);
  const [bannerErr, setBannerErr] = useState<Error | null>(null);
  const [removeBanner, setRemoveBanner] = useState(false);
  const [name, setName] = useState('');
  const [googleCalendarEmail, setGoogleCalendarEmail] = useState('');
  const [calendarEmailErr, setCalendarEmailErr] = useState<string | null>(null);
  const [country, setCountry] = useState<Country>('OM');
  const [phone, setPhone] = useState('');
  const [subject, setSubject] = useState('');
  const [courseFocus, setCourseFocus] = useState<CourseType>('ACADEMIC');
  const [selectedGradeIds, setSelectedGradeIds] = useState<string[]>([]);
  const [customGradeInput, setCustomGradeInput] = useState('');
  const [customGrades, setCustomGrades] = useState<string[]>([]);
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [gradeId, setGradeId] = useState('');
  const [landingSlug, setLandingSlug] = useState('');
  const [landingBio, setLandingBio] = useState('');
  const [landingVideoUrl, setLandingVideoUrl] = useState('');
  const [landingPublished, setLandingPublished] = useState(false);
  const [theme, setTheme] = useState<TeacherTheme>(normalizeTheme(null));
  const [teacherTab, setTeacherTab] = useState<TeacherSettingsTab>('personal');
  const [init, setInit] = useState(false);
  const [landingInit, setLandingInit] = useState(false);

  const { data: subjects = [] } = useQuery<CategoryItem[]>({
    queryKey: ['categories'],
    queryFn: () => api('/api/onboarding/categories'),
    enabled: user?.role === 'TEACHER',
  });
  const { data: grades = [] } = useQuery<GradeItem[]>({
    queryKey: ['grades-list', country],
    queryFn: () => api(`/api/onboarding/grades?country=${country}`),
    enabled: user?.role === 'STUDENT' || user?.role === 'TEACHER',
  });

  const showTelegram = !isDemoMode();
  const telegramStatusQ = useQuery({
    queryKey: ['telegram-status'],
    queryFn: () => notificationsDispatcherApi.getTelegramStatus(),
    enabled: showTelegram && user?.role === 'TEACHER',
  });

  if (user && !init) {
    setName(user.name);
    setCountry(user.country ?? 'OM');
    setPhone(user.phoneNumber ?? '');
    setCourseFocus(user.courseFocus ?? 'ACADEMIC');
    setSubject('');
    setInit(true);
  }
  if (me?.user && !landingInit) {
    setGoogleCalendarEmail(me.user.googleCalendarEmail ?? '');
    setLandingSlug(me.user.landingSlug ?? '');
    setLandingBio(me.user.landingBio ?? '');
    setLandingVideoUrl(me.user.landingVideoUrl ?? '');
    setLandingPublished(me.user.landingPublished);
    setTheme(normalizeTheme(me.user.landingTheme));
    setDateOfBirth(me.user.dateOfBirth ?? '');
    setGradeId(me.user.gradeId ?? '');
    setCourseFocus(me.courseFocus ?? me.user.courseFocus ?? 'ACADEMIC');
    setSelectedGradeIds((me.taughtGrades ?? me.user.taughtGrades ?? []).map((g) => g.id));
    setLandingInit(true);
  }

  const pickAvatar = (file: File) => {
    if (file.size > 2 * 1024 * 1024) {
      setAvatarErr(new Error(t('imageTooLarge')));
      return;
    }
    setAvatarErr(null);
    if (avatarPreview) URL.revokeObjectURL(avatarPreview);
    setAvatarFile(file);
    setAvatarPreview(URL.createObjectURL(file));
  };

  const pickBanner = (file: File) => {
    if (file.size > 5 * 1024 * 1024) {
      setBannerErr(new Error(t('imageTooLarge')));
      return;
    }
    setBannerErr(null);
    if (bannerPreview) URL.revokeObjectURL(bannerPreview);
    setBannerFile(file);
    setBannerPreview(URL.createObjectURL(file));
    setRemoveBanner(false);
  };

  const handleRemoveBanner = () => {
    if (bannerPreview) URL.revokeObjectURL(bannerPreview);
    setBannerFile(null);
    setBannerPreview(null);
    setRemoveBanner(!bannerPreview);
  };

  const save = useMutation({
    mutationFn: async () => {
      let image: string | undefined;
      let landingBanner: string | null | undefined;
      try {
        image = avatarFile ? await uploadFile('/api/storage/avatar', avatarFile) : undefined;
        landingBanner = bannerFile
          ? await uploadFile('/api/storage/banner', bannerFile)
          : removeBanner
            ? null
            : undefined;
        return await api('/api/me', {
          method: 'PATCH',
          body: {
            name,
            country,
            phoneNumber: phone || undefined,
            subject: user?.role === 'TEACHER' && subject ? subject : undefined,
            ...(image ? { image } : {}),
            ...(landingBanner !== undefined ? { landingBanner } : {}),
            ...(user?.role === 'STUDENT'
              ? { dateOfBirth: dateOfBirth || null, gradeId: gradeId || null }
              : {}),
            ...(user?.role === 'TEACHER'
              ? {
                  ...(landingInit
                    ? { googleCalendarEmail: googleCalendarEmail.trim() || null }
                    : {}),
                  courseFocus,
                  gradeIds: selectedGradeIds,
                  customGrades: customGrades.length ? customGrades : undefined,
                  landingSlug,
                  landingBio,
                  landingVideoUrl: landingVideoUrl.trim() || null,
                  landingPublished,
                  landingTheme: theme,
                }
              : {}),
          },
        });
      } catch (error) {
        await Promise.all([deleteUploadedObject(image), deleteUploadedObject(landingBanner)]);
        throw error;
      }
    },
    onSuccess: () => {
      toast.success(t('saved'));
      if (avatarPreview) URL.revokeObjectURL(avatarPreview);
      if (bannerPreview) URL.revokeObjectURL(bannerPreview);
      setAvatarFile(null);
      setAvatarPreview(null);
      setBannerFile(null);
      setBannerPreview(null);
      setRemoveBanner(false);
      setVersion(Date.now());
      void qc.invalidateQueries({ queryKey: ['session'] });
      void qc.invalidateQueries({ queryKey: ['me'] });
    },
  });

  if (isLoading || !user) return <Loading />;
  const subjectItem = me?.user.subjectCategoryId
    ? subjects.find((s) => s.id === me.user.subjectCategoryId)
    : null;
  const subjectName = subjectItem ? localizeName(subjectItem, lang) : null;
  const toggleGrade = (id: string) => {
    setSelectedGradeIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };
  const addCustomGrade = () => {
    const trimmed = customGradeInput.trim();
    if (!trimmed) return;
    if (!customGrades.includes(trimmed)) {
      setCustomGrades((prev) => [...prev, trimmed]);
    }
    setCustomGradeInput('');
  };

  const isTeacher = user.role === 'TEACHER';
  const telegramConfigured = Boolean(telegramStatusQ.data?.botConfigured);
  const showSaveButton = !isTeacher || teacherTab === 'personal' || teacherTab === 'public';

  const handleSave = () => {
    if (isTeacher && landingInit && !isValidCalendarEmail(googleCalendarEmail)) {
      const msg = t('profileCalendarEmailInvalid');
      setCalendarEmailErr(msg);
      toast.error(msg);
      return;
    }
    setCalendarEmailErr(null);
    save.mutate();
  };

  return (
    <Page
      title={t('profile')}
      wide
      right={
        showSaveButton ? (
          <Button
            onClick={handleSave}
            disabled={!name.trim() || save.isPending || (mePending && !landingInit)}
          >
            {t('save')}
          </Button>
        ) : undefined
      }
    >
      {isTeacher ? (
        <div className="flex flex-col gap-6">
          <div
            role="tablist"
            aria-label={t('profile')}
            className="flex gap-1 overflow-x-auto rounded-xl border border-line bg-surface p-1"
          >
            {TEACHER_TABS.map(({ key, labelKey }) => (
              <button
                key={key}
                type="button"
                role="tab"
                id={`teacher-profile-tab-${key}`}
                aria-selected={teacherTab === key}
                aria-controls={`teacher-profile-panel-${key}`}
                onClick={() => setTeacherTab(key)}
                className={`min-h-10 shrink-0 whitespace-nowrap rounded-lg px-4 py-2 text-sm font-semibold transition ${
                  teacherTab === key
                    ? 'bg-primary text-white'
                    : 'text-ink-soft hover:bg-primary-light hover:text-primary-dark'
                }`}
              >
                {key === 'personal' && !telegramConfigured ? t('accountData') : t(labelKey)}
              </button>
            ))}
          </div>

          <div
            role="tabpanel"
            id={`teacher-profile-panel-${teacherTab}`}
            aria-labelledby={`teacher-profile-tab-${teacherTab}`}
            className="flex flex-col gap-6"
          >
            {teacherTab === 'personal' && (
              <>
                <AccountDataCard
                  user={user}
                  version={version}
                  avatarPreview={avatarPreview}
                  avatarErr={avatarErr}
                  onPickAvatar={pickAvatar}
                  name={name}
                  onNameChange={setName}
                  country={country}
                  onCountryChange={setCountry}
                  phone={phone}
                  onPhoneChange={setPhone}
                  dateOfBirth={dateOfBirth}
                  onDateOfBirthChange={setDateOfBirth}
                  gradeId={gradeId}
                  onGradeIdChange={setGradeId}
                  grades={grades}
                  courseFocus={courseFocus}
                  onCourseFocusChange={setCourseFocus}
                  subject={subject}
                  onSubjectChange={setSubject}
                  subjectName={subjectName}
                  subjects={subjects}
                  selectedGradeIds={selectedGradeIds}
                  onToggleGrade={toggleGrade}
                  customGrades={customGrades}
                  onRemoveCustomGrade={(cg) => setCustomGrades((prev) => prev.filter((item) => item !== cg))}
                  customGradeInput={customGradeInput}
                  onCustomGradeInputChange={setCustomGradeInput}
                  onAddCustomGrade={addCustomGrade}
                  isSaving={save.isPending}
                  saveError={save.error}
                />
                <Card>
                  <Input
                    label={t('googleCalendarEmailLabel')}
                    type="email"
                    value={googleCalendarEmail}
                    onChange={(e) => {
                      setGoogleCalendarEmail(e.target.value);
                      if (calendarEmailErr) setCalendarEmailErr(null);
                    }}
                    placeholder={t('googleCalendarEmailPlaceholder')}
                    error={calendarEmailErr ?? undefined}
                    dir="ltr"
                  />
                  <p className="mt-2 text-xs text-ink-soft">{t('googleCalendarEmailHelper')}</p>
                  {save.error && (
                    <div className="mt-3">
                      <ErrorBox error={save.error} />
                    </div>
                  )}
                </Card>
                {showTelegram && <TelegramConnectCard />}
              </>
            )}

            {teacherTab === 'subscription' && <TeacherEntitlementsCard user={user} />}

            {teacherTab === 'reviews' && <TeacherReviewsCard />}

            {teacherTab === 'public' && (
              <TeacherLandingCard
                landingSlug={landingSlug}
                onLandingSlugChange={setLandingSlug}
                landingBio={landingBio}
                onLandingBioChange={setLandingBio}
                landingVideoUrl={landingVideoUrl}
                onLandingVideoUrlChange={setLandingVideoUrl}
                landingPublished={landingPublished}
                onLandingPublishedChange={setLandingPublished}
                theme={theme}
                onThemeChange={setTheme}
                bannerPreview={bannerPreview}
                currentBannerUrl={me?.bannerUrl ?? null}
                removeBanner={removeBanner}
                onRemoveBanner={handleRemoveBanner}
                onPickBanner={pickBanner}
                bannerErr={bannerErr}
                isSaving={save.isPending}
                displayName={name || user.name}
                subjectName={subjectName}
              />
            )}
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-6">
          <AccountDataCard
            user={user}
            version={version}
            avatarPreview={avatarPreview}
            avatarErr={avatarErr}
            onPickAvatar={pickAvatar}
            name={name}
            onNameChange={setName}
            country={country}
            onCountryChange={setCountry}
            phone={phone}
            onPhoneChange={setPhone}
            dateOfBirth={dateOfBirth}
            onDateOfBirthChange={setDateOfBirth}
            gradeId={gradeId}
            onGradeIdChange={setGradeId}
            grades={grades}
            courseFocus={courseFocus}
            onCourseFocusChange={setCourseFocus}
            subject={subject}
            onSubjectChange={setSubject}
            subjectName={subjectName}
            subjects={subjects}
            selectedGradeIds={selectedGradeIds}
            onToggleGrade={toggleGrade}
            customGrades={customGrades}
            onRemoveCustomGrade={(cg) => setCustomGrades((prev) => prev.filter((item) => item !== cg))}
            customGradeInput={customGradeInput}
            onCustomGradeInputChange={setCustomGradeInput}
            onAddCustomGrade={addCustomGrade}
            isSaving={save.isPending}
            saveError={save.error}
          />

          {user.role === 'STUDENT' && (
            <MonitoringCodeCard monitoringCode={me?.user.monitoringCode} />
          )}

          {showTelegram && <TelegramConnectCard />}
        </div>
      )}
    </Page>
  );
}

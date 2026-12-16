import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api, type SessionUser } from '../lib/api';
import { sessionQuery } from '../lib/session';
import { localizeName, useLang } from '../lib/i18n';
import { Button, Loading, Page } from '../components/ui';
import { normalizeTheme } from '../lib/theme';
import { deleteUploadedObject, uploadFile } from '../lib/upload';
import type { CategoryItem, Country, CourseType, GradeItem, MeResponse, TeacherTheme } from '../../../shared/api';
import { AccountDataCard } from './profile/AccountDataCard';
import { MonitoringCodeCard } from './profile/MonitoringCodeCard';
import { TeacherEntitlementsCard } from './profile/TeacherEntitlementsCard';
import { TeacherLandingCard } from './profile/TeacherLandingCard';

export default function Profile() {
  const { t, lang } = useLang();
  const qc = useQueryClient();
  const { data, isLoading } = useQuery(sessionQuery);
  const { data: me } = useQuery({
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
  const [landingPublished, setLandingPublished] = useState(false);
  const [theme, setTheme] = useState<TeacherTheme>(normalizeTheme(null));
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

  if (user && !init) {
    setName(user.name);
    setCountry(user.country ?? 'OM');
    setPhone(user.phoneNumber ?? '');
    setCourseFocus(user.courseFocus ?? 'ACADEMIC');
    setSubject('');
    setInit(true);
  }
  if (me?.user && !landingInit) {
    setLandingSlug(me.user.landingSlug ?? '');
    setLandingBio(me.user.landingBio ?? '');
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
                  courseFocus,
                  gradeIds: selectedGradeIds,
                  customGrades: customGrades.length ? customGrades : undefined,
                  landingSlug,
                  landingBio,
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

  return (
    <Page
      title={t('profile')}
      right={
        <Button onClick={() => save.mutate()} disabled={!name.trim() || save.isPending}>
          {t('save')}
        </Button>
      }
    >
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

        {user.role === 'TEACHER' && <TeacherEntitlementsCard user={user} />}

        {user.role === 'TEACHER' && (
          <TeacherLandingCard
            landingSlug={landingSlug}
            onLandingSlugChange={setLandingSlug}
            landingBio={landingBio}
            onLandingBioChange={setLandingBio}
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
    </Page>
  );
}

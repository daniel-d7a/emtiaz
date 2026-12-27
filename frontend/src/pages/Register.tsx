import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { authApi, onboardingApi, type CategoryItem, type Country, type CourseType, type GradeItem } from '../lib/api';
import { clearSignupAttribution, getSignupAttribution } from '../lib/attribution';
import { sessionQuery } from '../lib/session';
import { useLang } from '../lib/i18n';
import { Card } from '../components/ui';
import { ReportProblemButton } from '../components/ReportProblemButton';
import type { AuthRoleSlug } from './Login';
import { RegisterHeader } from './register/RegisterHeader';
import { Step1AccountForm } from './register/Step1AccountForm';
import { Step2ContactForm } from './register/Step2ContactForm';
import { Step3RoleDetailsForm } from './register/Step3RoleDetailsForm';
import { Step4Welcome } from './register/Step4Welcome';

function normalizeRoleSlug(raw?: string, hasJoin?: boolean): AuthRoleSlug {
  if (raw === 'teacher' || raw === 'student' || raw === 'parent') return raw;
  return hasJoin ? 'student' : 'teacher';
}

export default function Register() {
  const params = useParams({ strict: false }) as { role?: string };
  const search = useSearch({ strict: false }) as { join?: string; entry?: string };
  const initialJoin = typeof search?.join === 'string' ? search.join : undefined;
  const initialEntry = typeof search?.entry === 'string' ? search.entry : undefined;

  const [activeRole, setActiveRole] = useState<AuthRoleSlug>(() =>
    normalizeRoleSlug(params?.role, Boolean(initialJoin)),
  );

  useEffect(() => {
    if (params?.role === 'teacher' || params?.role === 'student' || params?.role === 'parent') {
      setActiveRole(params.role);
    }
  }, [params?.role]);

  const isTeacher = activeRole === 'teacher';
  const isParent = activeRole === 'parent';
  const isStudent = activeRole === 'student';

  const { t } = useLang();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const [step, setStep] = useState<1 | 2 | 3 | 4>(1);

  // Step 1 state
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // Step 2 state
  const [country, setCountry] = useState<Country>('OM');
  const [phone, setPhone] = useState('');

  // Step 3 Teacher state
  const [courseFocus, setCourseFocus] = useState<CourseType>('ACADEMIC');
  const [selectedGradeIds, setSelectedGradeIds] = useState<string[]>([]);
  const [customGrade, setCustomGrade] = useState('');
  const [academicSubject, setAcademicSubject] = useState('');
  const [selectedTrack, setSelectedTrack] = useState('');
  const [customTrack, setCustomTrack] = useState('');

  // Step 3 Student state
  const [studentGradeId, setStudentGradeId] = useState('');
  const [joinCodeInput, setJoinCodeInput] = useState(initialJoin ?? '');
  const [entryCodeInput, setEntryCodeInput] = useState(initialEntry ?? '');
  const [joinedGroupId, setJoinedGroupId] = useState<string | null>(null);

  // Step 3 Parent state
  const [studentPhoneOrCode, setStudentPhoneOrCode] = useState('');

  const [error, setError] = useState<Error | null>(null);
  const [busy, setBusy] = useState(false);

  const { data: categories = [] } = useQuery<CategoryItem[]>({
    queryKey: ['onboarding-categories'],
    queryFn: () => onboardingApi.listCategories(),
    enabled: isTeacher,
  });

  const { data: grades = [] } = useQuery<GradeItem[]>({
    queryKey: ['onboarding-grades', country],
    queryFn: () => onboardingApi.listGrades(country),
    enabled: isTeacher || isStudent,
  });

  useEffect(() => {
    document.title = `${t('register')} — ${t('appName')}`;
  }, [t]);

  const selectRole = (nextRole: AuthRoleSlug) => {
    setActiveRole(nextRole);
    setError(null);
    setStep(1);
    void navigate({
      to: '/register/$role',
      params: { role: nextRole },
      search: { join: initialJoin, entry: initialEntry },
    });
  };

  const toggleGrade = (gradeId: string) => {
    setSelectedGradeIds((prev) =>
      prev.includes(gradeId) ? prev.filter((id) => id !== gradeId) : [...prev, gradeId],
    );
  };

  const handleStep1Next = async () => {
    setError(null);
    if (!name.trim()) {
      setError(new Error(t('name')));
      return;
    }
    if (password.length < 8) {
      setError(new Error(t('passwordMin')));
      return;
    }
    const trimmedEmail = email.trim();
    if (isTeacher && !trimmedEmail) {
      setError(new Error(t('emailInvalid')));
      return;
    }
    if (trimmedEmail) {
      setBusy(true);
      try {
        const res = await onboardingApi.checkAvailability({ email: trimmedEmail });
        if (!res.available) {
          setError(
            new Error(
              res.reason?.toLowerCase().includes('already')
                ? t('emailAlreadyRegistered')
                : t('emailInvalid'),
            ),
          );
          return;
        }
      } catch (e) {
        setError(e as Error);
        return;
      } finally {
        setBusy(false);
      }
    }
    setStep(2);
  };

  const handleStep2Next = async () => {
    setError(null);
    const trimmedPhone = phone.trim();
    if (!trimmedPhone) {
      setError(new Error(t('phoneInvalid')));
      return;
    }
    setBusy(true);
    try {
      const res = await onboardingApi.checkAvailability({
        phoneNumber: trimmedPhone,
        country,
      });
      if (!res.available) {
        setError(
          new Error(
            res.reason?.toLowerCase().includes('already')
              ? t('phoneAlreadyRegistered')
              : t('invalidPhoneForCountry'),
          ),
        );
        return;
      }
      setStep(3);
    } catch (e) {
      setError(e as Error);
    } finally {
      setBusy(false);
    }
  };

  const handleCompleteRegistration = async () => {
    setError(null);
    setBusy(true);
    try {
      const attribution = getSignupAttribution();
      if (isTeacher) {
        const customGrades = customGrade.trim() ? [customGrade.trim()] : undefined;
        const subjectValue =
          courseFocus === 'GENERAL'
            ? customTrack.trim() || selectedTrack.trim()
            : academicSubject.trim() || customGrade.trim() || undefined;

        if (courseFocus === 'GENERAL' && !subjectValue) {
          setError(new Error(t('selectGeneralTrack')));
          setBusy(false);
          return;
        }
        if (
          courseFocus === 'ACADEMIC' &&
          !subjectValue &&
          selectedGradeIds.length === 0 &&
          !customGrades?.length
        ) {
          setError(new Error(t('selectYourGrades')));
          setBusy(false);
          return;
        }

        await onboardingApi.registerTeacher({
          name: name.trim(),
          email: email.trim() || undefined,
          password,
          phoneNumber: phone.trim(),
          country,
          courseFocus,
          gradeIds: courseFocus === 'ACADEMIC' ? selectedGradeIds : undefined,
          customGrades: courseFocus === 'ACADEMIC' ? customGrades : undefined,
          subject: subjectValue,
          ...attribution,
        });
      } else if (isParent) {
        const rawChild = studentPhoneOrCode.trim();
        const isMonitoringCode =
          rawChild.length === 8 && /^[A-Za-z0-9]{8}$/.test(rawChild) && !/^\d{8}$/.test(rawChild);
        await onboardingApi.registerParent({
          name: name.trim(),
          email: email.trim() || undefined,
          password,
          phoneNumber: phone.trim(),
          country,
          monitoringCode: isMonitoringCode ? rawChild.toUpperCase() : undefined,
          studentPhone: rawChild && !isMonitoringCode ? rawChild : undefined,
          ...attribution,
        });
      } else {
        await onboardingApi.registerStudent({
          name: name.trim(),
          password,
          phoneNumber: phone.trim(),
          email: email.trim() || undefined,
          country,
          gradeId: studentGradeId || undefined,
          ...attribution,
        });
      }
      clearSignupAttribution();

      const loginIdentifier = isTeacher && email.trim() ? email.trim() : phone.trim();
      await authApi.login(loginIdentifier, password);
      qc.clear();
      await qc.fetchQuery(sessionQuery);

      if (isStudent && joinCodeInput.trim()) {
        try {
          const joined = await onboardingApi.joinByCode(
            joinCodeInput.trim(),
            entryCodeInput.trim() || undefined,
          );
          if (joined?.group?.id) {
            setJoinedGroupId(joined.group.id);
          }
        } catch {
          // Even if the optional join code failed or requires entry on dashboard, account is ready.
        }
      }

      setStep(4);
    } catch (e) {
      setError(e as Error);
    } finally {
      setBusy(false);
    }
  };

  const enterDashboard = () => {
    if (isTeacher) {
      void navigate({ to: '/teacher/dashboard' });
      return;
    }
    if (isParent) {
      void navigate({ to: '/parent/children' });
      return;
    }
    if (joinedGroupId) {
      void navigate({ to: '/student/groups/$groupId', params: { groupId: joinedGroupId } });
      return;
    }
    if (joinCodeInput.trim()) {
      void navigate({
        to: '/join/$joinCode',
        params: { joinCode: joinCodeInput.trim().toUpperCase() },
        search: { entry: entryCodeInput.trim() || undefined },
      });
      return;
    }
    void navigate({ to: '/student/dashboard' });
  };

  const currentRoleLabel = isTeacher
    ? t('teacherRoleTab')
    : isParent
      ? t('parentRoleTab')
      : t('studentRoleTab');

  return (
    <div className="mx-auto max-w-lg p-4">
      <Card className="mt-8">
        {step !== 4 && (
          <RegisterHeader
            activeRole={activeRole}
            currentRoleLabel={currentRoleLabel}
            step={step}
            onSelectRole={selectRole}
          />
        )}

        {step === 1 && (
          <Step1AccountForm
            currentRoleLabel={currentRoleLabel}
            isTeacher={isTeacher}
            name={name}
            onNameChange={setName}
            email={email}
            onEmailChange={setEmail}
            password={password}
            onPasswordChange={setPassword}
            error={error}
            busy={busy}
            onSubmit={() => void handleStep1Next()}
          />
        )}

        {step === 2 && (
          <Step2ContactForm
            currentRoleLabel={currentRoleLabel}
            country={country}
            onCountryChange={(nextCountry) => {
              setCountry(nextCountry);
              setSelectedGradeIds([]);
              setStudentGradeId('');
            }}
            phone={phone}
            onPhoneChange={setPhone}
            error={error}
            busy={busy}
            onPrevious={() => {
              setError(null);
              setStep(1);
            }}
            onSubmit={() => void handleStep2Next()}
          />
        )}

        {step === 3 && (
          <Step3RoleDetailsForm
            isTeacher={isTeacher}
            isParent={isParent}
            isStudent={isStudent}
            country={country}
            categories={categories}
            grades={grades}
            courseFocus={courseFocus}
            onCourseFocusChange={setCourseFocus}
            selectedGradeIds={selectedGradeIds}
            onToggleGrade={toggleGrade}
            customGrade={customGrade}
            onCustomGradeChange={setCustomGrade}
            academicSubject={academicSubject}
            onAcademicSubjectChange={setAcademicSubject}
            selectedTrack={selectedTrack}
            onSelectedTrackChange={setSelectedTrack}
            customTrack={customTrack}
            onCustomTrackChange={setCustomTrack}
            studentGradeId={studentGradeId}
            onStudentGradeIdChange={setStudentGradeId}
            joinCodeInput={joinCodeInput}
            onJoinCodeInputChange={setJoinCodeInput}
            entryCodeInput={entryCodeInput}
            onEntryCodeInputChange={setEntryCodeInput}
            studentPhoneOrCode={studentPhoneOrCode}
            onStudentPhoneOrCodeChange={setStudentPhoneOrCode}
            error={error}
            busy={busy}
            onPrevious={() => {
              setError(null);
              setStep(2);
            }}
            onSubmit={() => void handleCompleteRegistration()}
          />
        )}

        {step === 4 && (
          <Step4Welcome
            currentRoleLabel={currentRoleLabel}
            name={name}
            isTeacher={isTeacher}
            isParent={isParent}
            onEnterDashboard={enterDashboard}
          />
        )}

        {step < 4 && (
          <p className="mt-5 border-t border-line pt-4 text-center text-sm text-ink-soft">
            {t('alreadyHaveAccount')}{' '}
            <Link
              to="/login/$role"
              params={{ role: activeRole }}
              search={{ join: initialJoin, entry: initialEntry }}
              className="font-bold text-primary underline"
            >
              {t('login')}
            </Link>
          </p>
        )}

        <div className="mt-4 flex justify-center">
          <ReportProblemButton context={`register-${activeRole}-step-${step}`} />
        </div>
      </Card>
    </div>
  );
}

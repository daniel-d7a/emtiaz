import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { createRoute, redirect, useNavigate } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { rootRoute } from '../routes/__root';
import { api, authApi } from '../lib/api';
import { sessionQuery } from '../lib/session';
import { localizeName, useLang } from '../lib/i18n';
import { Button, Card, ErrorBox, Input, Select } from '../components/ui';
import type { GradeItem, Role } from '../../../shared/api';

function homeForRole(role: Role): string {
  if (role === 'TEACHER') return '/teacher/dashboard';
  if (role === 'PARENT') return '/parent/children';
  if (role === 'ADMIN') return '/admin/dashboard';
  return '/student/dashboard';
}

type CompleteProfileForm = {
  role: 'TEACHER' | 'STUDENT' | 'PARENT';
  country: 'OM' | 'EG';
  phoneNumber: string;
  gradeId: string;
  courseFocus: 'ACADEMIC' | 'GENERAL';
  subject: string;
  monitoringCode: string;
};

function CompleteProfilePage() {
  const { t, lang } = useLang();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const schema = z
    .object({
      role: z.enum(['STUDENT', 'TEACHER', 'PARENT']),
      country: z.enum(['OM', 'EG']),
      phoneNumber: z.string().trim().min(1, t('phoneInvalid')),
      gradeId: z.string(),
      courseFocus: z.enum(['ACADEMIC', 'GENERAL']),
      subject: z.string(),
      monitoringCode: z.string(),
    })
    .superRefine((data, ctx) => {
      if (data.role === 'STUDENT' && !data.gradeId.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: t('gradeRequired'),
          path: ['gradeId'],
        });
      }
      if (data.role === 'TEACHER' && !data.subject.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: t('subjectRequired'),
          path: ['subject'],
        });
      }
    });

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors },
  } = useForm<CompleteProfileForm>({
    resolver: zodResolver(schema),
    defaultValues: {
      role: 'STUDENT',
      country: 'OM',
      phoneNumber: '',
      gradeId: '',
      courseFocus: 'ACADEMIC',
      subject: '',
      monitoringCode: '',
    },
  });

  const role = watch('role');
  const country = watch('country');

  const gradesQ = useQuery({
    queryKey: ['public', 'grades', country],
    queryFn: () => api<GradeItem[]>(`/api/public/grades?country=${country}`),
  });

  useEffect(() => {
    setValue('gradeId', '');
  }, [country, setValue]);

  const mutation = useMutation({
    mutationFn: (data: CompleteProfileForm) =>
      authApi.completeProfile({
        role: data.role,
        country: data.country,
        phoneNumber: data.phoneNumber.trim(),
        ...(data.role === 'STUDENT' && data.gradeId ? { gradeId: data.gradeId } : {}),
        ...(data.role === 'TEACHER'
          ? { courseFocus: data.courseFocus, subject: data.subject.trim() }
          : {}),
        ...(data.role === 'PARENT' && data.monitoringCode.trim()
          ? { monitoringCode: data.monitoringCode.trim() }
          : {}),
      }),
    onSuccess: async (_res, data) => {
      await qc.invalidateQueries({ queryKey: ['session'] });
      await navigate({ to: homeForRole(data.role) as any });
    },
  });

  const grades = gradesQ.data ?? [];

  return (
    <div className="mx-auto max-w-md p-4">
      <Card className="mt-8">
        <h1 className="text-xl font-bold">{t('completeProfileTitle')}</h1>
        <p className="mt-1 text-sm text-ink-soft">{t('completeProfileDesc')}</p>

        <form
          className="mt-5 flex flex-col gap-4"
          onSubmit={handleSubmit((data) => mutation.mutate(data))}
        >
          <Select
            label={t('accountRole')}
            {...register('role')}
            error={errors.role?.message}
          >
            <option value="STUDENT">{t('student')}</option>
            <option value="TEACHER">{t('teacher')}</option>
            <option value="PARENT">{t('parent')}</option>
          </Select>

          <Select
            label={t('country')}
            {...register('country')}
            error={errors.country?.message}
          >
            <option value="OM">{t('oman')}</option>
            <option value="EG">{t('egypt')}</option>
          </Select>

          <Input
            label={t('phoneWhatsapp')}
            placeholder={country === 'OM' ? '9XXXXXXX' : '01XXXXXXXXX'}
            dir="ltr"
            {...register('phoneNumber')}
            error={errors.phoneNumber?.message}
          />

          {role === 'STUDENT' && (
            <Select
              label={t('grade')}
              {...register('gradeId')}
              error={errors.gradeId?.message}
            >
              <option value="">{t('selectGradePlaceholder')}</option>
              {grades.map((g) => (
                <option key={g.id} value={g.id}>
                  {localizeName(g, lang)}
                </option>
              ))}
            </Select>
          )}

          {role === 'TEACHER' && (
            <>
              <Select
                label={t('courseFocus')}
                {...register('courseFocus')}
                error={errors.courseFocus?.message}
              >
                <option value="ACADEMIC">{t('academicFocus')}</option>
                <option value="GENERAL">{t('generalFocus')}</option>
              </Select>
              <Input
                label={t('subjectSpecialization')}
                placeholder={t('subjectPlaceholder')}
                {...register('subject')}
                error={errors.subject?.message}
              />
            </>
          )}

          {role === 'PARENT' && (
            <Input
              label={t('monitoringCodeOptional')}
              dir="ltr"
              {...register('monitoringCode')}
              error={errors.monitoringCode?.message}
            />
          )}

          {mutation.error ? <ErrorBox error={mutation.error} /> : null}

          <Button type="submit" disabled={mutation.isPending}>
            {t('saveAndContinue')}
          </Button>
        </form>
      </Card>
    </div>
  );
}

export const completeProfileRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/complete-profile',
  beforeLoad: async () => {
    const session = await qcEnsure();
    if (!session?.user) throw redirect({ to: '/login' });
    if (session.user.role === 'ADMIN' || session.user.phoneNumber) {
      throw redirect({ to: homeForRole(session.user.role) as any });
    }
    return session;
  },
  component: CompleteProfilePage,
});

async function qcEnsure() {
  const { queryClient } = await import('../lib/queryClient');
  return queryClient.ensureQueryData(sessionQuery);
}

import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation } from '@tanstack/react-query';
import { createRoute, Link, useSearch } from '@tanstack/react-router';
import { rootRoute } from '../routes/__root';
import { authApi } from '../lib/api';
import { useLang } from '../lib/i18n';
import { Button, Card, ErrorBox, Input } from '../components/ui';

type ResetPasswordForm = { password: string; confirm: string };

function ResetPasswordPage() {
  const { t } = useLang();
  const search = useSearch({ from: resetPasswordRoute.id }) as { token?: string; error?: string };
  const [done, setDone] = useState(false);
  const [tokenError, setTokenError] = useState<Error | null>(null);

  const schema = z
    .object({
      password: z.string().min(8, t('passwordMin')),
      confirm: z.string().min(8, t('passwordMin')),
    })
    .refine((d) => d.password === d.confirm, {
      message: t('passwordMismatch'),
      path: ['confirm'],
    });

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ResetPasswordForm>({
    resolver: zodResolver(schema),
    defaultValues: { password: '', confirm: '' },
  });

  const mutation = useMutation({
    mutationFn: (data: ResetPasswordForm) => authApi.resetPassword(data.password, search.token!),
    onSuccess: () => setDone(true),
  });

  const onSubmit = (data: ResetPasswordForm) => {
    if (!search.token) {
      setTokenError(new Error(t('resetTokenMissing')));
      return;
    }
    setTokenError(null);
    mutation.mutate(data);
  };

  const displayError = tokenError ?? mutation.error;

  return (
    <div className="mx-auto max-w-md p-4">
      <Card className="mt-10">
        <h1 className="text-xl font-bold">
          {t('resetPasswordPageTitle')}
        </h1>

        {search.error ? (
          <div className="mt-4 rounded-xl border border-secondary/30 bg-secondary-light p-4 text-sm text-ink">
            {t('resetLinkInvalid')}
          </div>
        ) : done ? (
          <div className="mt-4 space-y-4">
            <div className="rounded-xl border border-primary/20 bg-primary-light p-4 text-sm text-primary-dark">
              {t('resetPasswordDone')}
            </div>
            <Link
              to="/login"
              className="inline-flex min-h-10 w-full items-center justify-center rounded-xl bg-primary px-4 py-2 text-sm font-bold text-white hover:bg-primary-dark"
            >
              {t('login')}
            </Link>
          </div>
        ) : (
          <form
            className="mt-5 flex flex-col gap-4"
            onSubmit={handleSubmit(onSubmit)}
          >
            <Input
              label={t('newPassword')}
              type="password"
              {...register('password')}
              error={errors.password?.message}
            />
            <Input
              label={t('confirmPassword')}
              type="password"
              {...register('confirm')}
              error={errors.confirm?.message}
            />
            {displayError ? <ErrorBox error={displayError} /> : null}
            <Button type="submit" disabled={mutation.isPending}>
              {t('savePassword')}
            </Button>
          </form>
        )}

        <div className="mt-5 text-center text-sm">
          <Link to="/forgot-password" className="font-semibold text-primary hover:underline">
            {t('requestNewLink')}
          </Link>
        </div>
      </Card>
    </div>
  );
}

export const resetPasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/reset-password',
  validateSearch: (s: Record<string, unknown>) => ({
    token: typeof s.token === 'string' ? s.token : undefined,
    error: typeof s.error === 'string' ? s.error : undefined,
  }),
  component: ResetPasswordPage,
});

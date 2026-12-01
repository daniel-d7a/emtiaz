import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation } from '@tanstack/react-query';
import { createRoute, Link } from '@tanstack/react-router';
import { rootRoute } from '../routes/__root';
import { authApi } from '../lib/api';
import { useLang } from '../lib/i18n';
import { Button, Card, ErrorBox, Input } from '../components/ui';

type ForgotPasswordForm = { email: string };

function ForgotPasswordPage() {
  const { t } = useLang();
  const [sent, setSent] = useState(false);

  const schema = z.object({
    email: z.string().trim().email(t('emailInvalid')),
  });

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ForgotPasswordForm>({
    resolver: zodResolver(schema),
    defaultValues: { email: '' },
  });

  const mutation = useMutation({
    mutationFn: (data: ForgotPasswordForm) => authApi.requestPasswordReset(data.email),
    onSuccess: () => setSent(true),
  });

  return (
    <div className="mx-auto max-w-md p-4">
      <Card className="mt-10">
        <h1 className="text-xl font-bold">
          {t('forgotPasswordPageTitle')}
        </h1>
        <p className="mt-1 text-sm text-ink-soft">
          {t('forgotPasswordPageDesc')}
        </p>

        {sent ? (
          <div className="mt-5 rounded-xl border border-primary/20 bg-primary-light p-4 text-sm text-primary-dark">
            {t('forgotPasswordSent')}
          </div>
        ) : (
          <form
            className="mt-5 flex flex-col gap-4"
            onSubmit={handleSubmit((data) => mutation.mutate(data))}
          >
            <Input
              label={t('email')}
              type="email"
              dir="ltr"
              {...register('email')}
              error={errors.email?.message}
            />
            {mutation.error ? <ErrorBox error={mutation.error} /> : null}
            <Button type="submit" disabled={mutation.isPending}>
              {t('sendResetLink')}
            </Button>
          </form>
        )}

        <div className="mt-5 text-center text-sm">
          <Link to="/login" className="font-semibold text-primary hover:underline">
            {t('backToSignIn')}
          </Link>
        </div>
      </Card>
    </div>
  );
}

export const forgotPasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/forgot-password',
  component: ForgotPasswordPage,
});

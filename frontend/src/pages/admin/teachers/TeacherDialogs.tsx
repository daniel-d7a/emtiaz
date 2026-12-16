import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation } from '@tanstack/react-query';
import { Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../../../lib/api';
import { localizeName, useLang } from '../../../lib/i18n';
import { Button, Dialog, ErrorBox, Input, Select } from '../../../components/ui';
import type { TaxonomyItem } from '../../../../../shared/api';
import type { TeacherRow } from './types';

const createSchema = z.object({
  name: z.string().trim().min(1),
  email: z.string().trim().email(),
  password: z.string().min(8),
  phoneNumber: z.string().trim().min(8).regex(/^[+\d\s()-]+$/),
  subject: z.string().trim().min(1),
});
type CreateValues = z.infer<typeof createSchema>;

const editSchema = z.object({
  name: z.string().trim().min(1),
  phoneNumber: z.string().trim(),
  subjectId: z.string(),
  isTopTeacher: z.boolean().default(false),
});
type EditValues = z.infer<typeof editSchema>;

export function CreateTeacherDialog({
  categories, onClose, onCreated,
}: {
  categories: TaxonomyItem[];
  onClose: () => void;
  onCreated: () => void;
}) {
  const { t, lang } = useLang();
  const { register, handleSubmit, formState: { errors } } = useForm<CreateValues>({
    resolver: zodResolver(createSchema),
    defaultValues: { name: '', email: '', password: '', phoneNumber: '', subject: '' },
  });
  const create = useMutation({
    mutationFn: (values: CreateValues) => api('/api/admin/teachers', {
      body: values,
    }),
    onSuccess: () => {
      toast.success(t('saved'));
      onCreated();
      onClose();
    },
  });

  return (
    <Dialog
      open
      onOpenChange={(next) => !next && onClose()}
      title={t('createTeacher')}
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>{t('cancel')}</Button>
          <Button type="submit" form="create-teacher-form" disabled={create.isPending}>{t('save')}</Button>
        </>
      )}
    >
      <form id="create-teacher-form" onSubmit={handleSubmit((values) => create.mutate(values))} noValidate>
        <div className="flex flex-col gap-3">
          <Input label={t('name')} error={errors.name && t('requiredField')} {...register('name')} />
          <Input label={t('email')} type="email" dir="ltr" error={errors.email && t('emailInvalid')} {...register('email')} />
          <Input label={t('password')} type="password" error={errors.password && t('passwordMin')} {...register('password')} />
          <Input label={t('phone')} dir="ltr" error={errors.phoneNumber && t('phoneInvalid')} {...register('phoneNumber')} />
          <Select label={t('specialization')} {...register('subject')}>
            <option value="">{t('choose')}</option>
            {categories.map((category) => (
              <option key={category.id} value={category.name}>{localizeName(category.name, lang)}</option>
            ))}
          </Select>
          {create.error && <ErrorBox error={create.error} />}
        </div>
      </form>
    </Dialog>
  );
}

export function EditTeacherDialog({
  teacher, categories, onClose, onSaved,
}: {
  teacher: TeacherRow;
  categories: TaxonomyItem[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t, lang } = useLang();
  const { register, handleSubmit, formState: { errors } } = useForm<EditValues>({
    resolver: zodResolver(editSchema),
    defaultValues: {
      name: teacher.name,
      phoneNumber: teacher.phoneNumber ?? '',
      subjectId: teacher.subjectCategoryId ?? '',
      isTopTeacher: teacher.isTopTeacher ?? false,
    },
  });
  const save = useMutation({
    mutationFn: (values: EditValues) => api(`/api/admin/teachers/${teacher.id}`, {
      method: 'PATCH',
      body: {
        name: values.name,
        phoneNumber: values.phoneNumber,
        subjectId: values.subjectId || null,
        isTopTeacher: values.isTopTeacher,
      },
    }),
    onSuccess: () => {
      toast.success(t('saved'));
      onSaved();
      onClose();
    },
  });

  return (
    <Dialog
      open
      onOpenChange={(next) => !next && onClose()}
      title={t('editTeacher')}
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>{t('cancel')}</Button>
          <Button type="submit" form="edit-teacher-form" disabled={save.isPending}>{t('save')}</Button>
        </>
      )}
    >
      <form id="edit-teacher-form" onSubmit={handleSubmit((values) => save.mutate(values))} noValidate>
        <div className="flex flex-col gap-3">
          <Input label={t('name')} error={errors.name && t('requiredField')} {...register('name')} />
          <Input label={t('phone')} dir="ltr" {...register('phoneNumber')} />
          <Select label={t('specialization')} {...register('subjectId')}>
            <option value="">{t('choose')}</option>
            {categories.map((category) => (
              <option key={category.id} value={category.id}>{localizeName(category.name, lang)}</option>
            ))}
          </Select>
          <label className="flex items-center gap-2 cursor-pointer select-none text-sm font-semibold rounded-lg border border-line p-2.5 hover:bg-surface-subtle">
            <input
              type="checkbox"
              className="h-4 w-4 rounded border-line text-primary focus:ring-primary"
              {...register('isTopTeacher')}
            />
            <span className="flex items-center gap-1.5 text-ink">
              <Sparkles size={16} className="text-amber-500" />
              {t('topTeacherToggle')}
            </span>
          </label>
          {save.error && <ErrorBox error={save.error} />}
        </div>
      </form>
    </Dialog>
  );
}

import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '../../../lib/api';
import { localizeName, useLang } from '../../../lib/i18n';
import { Button, Dialog, ErrorBox, Input, Select } from '../../../components/ui';
import type { TaxonomyItem } from '../../../../../shared/api';
import type { StudentRow } from './types';

const phoneRule = z.string().trim().min(8).regex(/^[+\d\s()-]+$/);

const createSchema = z.object({
  name: z.string().trim().min(1),
  phoneNumber: phoneRule,
  email: z.string().trim().refine((v) => !v || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v)),
  password: z.string().min(8),
  gradeId: z.string(),
});
type CreateValues = z.infer<typeof createSchema>;

const editSchema = z.object({
  name: z.string().trim().min(1),
  phoneNumber: phoneRule,
  gradeId: z.string(),
});
type EditValues = z.infer<typeof editSchema>;

export function CreateStudentDialog({
  grades, onClose, onCreated,
}: {
  grades: TaxonomyItem[];
  onClose: () => void;
  onCreated: () => void;
}) {
  const { t, lang } = useLang();
  const { register, handleSubmit, formState: { errors } } = useForm<CreateValues>({
    resolver: zodResolver(createSchema),
    defaultValues: { name: '', phoneNumber: '', email: '', password: '', gradeId: '' },
  });
  const create = useMutation({
    mutationFn: (values: CreateValues) => api('/api/admin/students', {
      body: {
        ...values,
        email: values.email || undefined,
        gradeId: values.gradeId || undefined,
      },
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
      title={t('createStudent')}
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>{t('cancel')}</Button>
          <Button type="submit" form="create-student-form" disabled={create.isPending}>{t('save')}</Button>
        </>
      )}
    >
      <form id="create-student-form" onSubmit={handleSubmit((values) => create.mutate(values))} noValidate>
        <div className="flex flex-col gap-3">
          <Input label={t('name')} error={errors.name && t('requiredField')} {...register('name')} />
          <Input label={t('phone')} dir="ltr" error={errors.phoneNumber && t('phoneInvalid')} {...register('phoneNumber')} />
          <Input label={t('emailOptional')} type="email" dir="ltr" error={errors.email && t('emailInvalid')} {...register('email')} />
          <Input label={t('password')} type="password" error={errors.password && t('passwordMin')} {...register('password')} />
          <Select label={t('grade')} {...register('gradeId')}>
            <option value="">{t('choose')}</option>
            {grades.map((grade) => (
              <option key={grade.id} value={grade.id}>{localizeName(grade.name, lang)}</option>
            ))}
          </Select>
          {create.error && <ErrorBox error={create.error} />}
        </div>
      </form>
    </Dialog>
  );
}

export function EditStudentDialog({
  student, grades, onClose, onSaved,
}: {
  student: StudentRow;
  grades: TaxonomyItem[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const { t, lang } = useLang();
  const { register, handleSubmit, formState: { errors } } = useForm<EditValues>({
    resolver: zodResolver(editSchema),
    defaultValues: {
      name: student.name,
      phoneNumber: student.phoneNumber ?? '',
      gradeId: student.gradeId ?? '',
    },
  });
  const save = useMutation({
    mutationFn: (values: EditValues) => api(`/api/admin/students/${student.id}`, {
      method: 'PATCH',
      body: {
        name: values.name,
        phoneNumber: values.phoneNumber,
        gradeId: values.gradeId || null,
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
      title={t('editStudent')}
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>{t('cancel')}</Button>
          <Button type="submit" form="edit-student-form" disabled={save.isPending}>{t('save')}</Button>
        </>
      )}
    >
      <form id="edit-student-form" onSubmit={handleSubmit((values) => save.mutate(values))} noValidate>
        <div className="flex flex-col gap-3">
          <Input label={t('name')} error={errors.name && t('requiredField')} {...register('name')} />
          <Input label={t('phone')} dir="ltr" error={errors.phoneNumber && t('phoneInvalid')} {...register('phoneNumber')} />
          <Select label={t('grade')} {...register('gradeId')}>
            <option value="">{t('choose')}</option>
            {grades.map((grade) => (
              <option key={grade.id} value={grade.id}>{localizeName(grade.name, lang)}</option>
            ))}
          </Select>
          {save.error && <ErrorBox error={save.error} />}
        </div>
      </form>
    </Dialog>
  );
}

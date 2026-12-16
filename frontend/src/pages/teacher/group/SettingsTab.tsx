import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../../../lib/api';
import { pacingQuery } from '../../../lib/queries';
import { getWeekdayOptions, parseDays, serializeDays, useLang, WEEKDAYS, type WeekdayKey } from '../../../lib/i18n';
import { Button, Card, ConfirmDialog, ErrorBox, IconButton, InfoHint, Input, Loading, Select } from '../../../components/ui';
import { copyToClipboard } from './shared';
import type { Group, TeacherGradebook as Gradebook } from '../../../../../shared/api';

const settingsSchema = z.object({
  name: z.string(),
  days: z.array(z.enum(WEEKDAYS)),
  time: z.string(),
  status: z.enum(['active', 'suspended']),
  joinCode: z.string().trim().min(1),
  whatsappMessage: z.string(),
  requiresEntryCode: z.boolean(),
});

type SettingsValues = z.infer<typeof settingsSchema>;

export function SettingsTab({ groupId }: { groupId: string }) {
  const { t } = useLang();
  const pacing = useQuery(pacingQuery(groupId));
  const gradebook = useQuery({
    queryKey: ['gradebook', groupId],
    queryFn: () => api<Gradebook>(`/api/teacher/groups/${groupId}/gradebook`),
  });

  if (pacing.isLoading) return <Loading />;
  if (pacing.error) return <ErrorBox error={pacing.error} />;
  if (!pacing.data) return null;

  return (
    <div className="flex flex-col gap-4">
      <GroupSettingsForm group={pacing.data.group} groupId={groupId} />
      <Card>
        <h3 className="font-bold">{t('gradeColumns')}</h3>
        {gradebook.isLoading ? (
          <div className="mt-3"><Loading /></div>
        ) : gradebook.error ? (
          <div className="mt-3"><ErrorBox error={gradebook.error} /></div>
        ) : (
          <GradeColumns groupId={groupId} columns={gradebook.data?.manualColumns ?? []} />
        )}
      </Card>
    </div>
  );
}

function GroupSettingsForm({ group, groupId }: { group: Group; groupId: string }) {
  const { t, lang } = useLang();
  const qc = useQueryClient();
  const dayOptions = getWeekdayOptions(lang);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    formState: { errors },
  } = useForm<SettingsValues>({
    resolver: zodResolver(settingsSchema),
    values: {
      name: group.name,
      days: parseDays(group.days),
      time: group.time ?? '',
      status: group.isActive ? 'active' : 'suspended',
      joinCode: group.joinCode,
      whatsappMessage: group.whatsappMessage ?? '',
      requiresEntryCode: group.requiresEntryCode,
    },
  });

  const days = watch('days');
  const joinCode = watch('joinCode');
  const toggleDay = (day: WeekdayKey) =>
    setValue(
      'days',
      days.includes(day) ? days.filter((item) => item !== day) : [...days, day],
      { shouldDirty: true },
    );

  const save = useMutation({
    mutationFn: (values: SettingsValues) =>
      api<Group>(`/api/teacher/groups/${groupId}`, {
        method: 'PATCH',
        body: {
          name: values.name,
          days: serializeDays(values.days),
          time: values.time.trim() || null,
          joinCode: values.joinCode.trim(),
          whatsappMessage: values.whatsappMessage.trim() || null,
          isActive: values.status === 'active',
          requiresEntryCode: values.requiresEntryCode,
        },
      }),
    onSuccess: () => {
      toast.success(t('saved'));
      void qc.invalidateQueries({ queryKey: ['pacing', groupId] });
      void qc.invalidateQueries({ queryKey: ['teacher-courses'] });
    },
    onError: (e) => toast.error((e as Error).message || t('errorOccurred')),
  });

  const joinUrl = `${window.location.origin}/join/${joinCode.trim()}`;

  return (
    <Card>
      <h3 className="font-bold">{t('settings')}</h3>
      <form onSubmit={handleSubmit((values) => save.mutate(values))} noValidate>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <Input label={t('name')} {...register('name')} />
          <Input label={t('time')} type="time" {...register('time')} />
          <Select label={t('status')} {...register('status')}>
            <option value="active">{t('active')}</option>
            <option value="suspended">{t('suspended')}</option>
          </Select>
          <Input
            label={t('joinCode')}
            dir="ltr"
            error={errors.joinCode?.message}
            {...register('joinCode')}
          />
        </div>
        <fieldset className="mt-4">
          <legend className="mb-2 text-sm font-semibold text-ink-soft">{t('days')}</legend>
          <div className="flex flex-wrap gap-2">
            {dayOptions.map((day) => (
              <label
                key={day.value}
                className={`flex min-h-10 cursor-pointer items-center rounded-xl border px-3 text-sm font-semibold ${
                  days.includes(day.value)
                    ? 'border-primary bg-primary-light text-primary-dark'
                    : 'border-line text-ink-soft'
                }`}
              >
                <input
                  type="checkbox"
                  className="sr-only"
                  checked={days.includes(day.value)}
                  onChange={() => toggleDay(day.value)}
                />
                {day.label}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="mt-3 flex items-center gap-2 text-sm font-semibold text-ink-soft">
          <input
            type="checkbox"
            {...register('requiresEntryCode')}
            className="size-4 accent-primary"
          />
          <span>{t('requiresEntryCode')}</span>
          <InfoHint
            title={t('hintEntryCodesTitle')}
            steps={[
              { title: t('hintEntryCodesStep1Title'), body: t('hintEntryCodesStep1Body') },
              { title: t('hintEntryCodesStep2Title'), body: t('hintEntryCodesStep2Body') },
              { title: t('hintEntryCodesStep3Title'), body: t('hintEntryCodesStep3Body') },
            ]}
          />
        </label>
        <p className="mt-2 text-xs text-ink-soft">{t('groupNameFallback')}</p>
        <label className="mt-3 block">
          <span className="mb-1 block text-sm font-semibold text-ink-soft">{t('whatsappMessage')}</span>
          <textarea
            {...register('whatsappMessage')}
            className="min-h-24 w-full rounded-xl border border-line bg-white px-4 py-3 outline-none focus:border-primary"
            placeholder={t('joinMessage')}
          />
        </label>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button type="submit" disabled={save.isPending || !joinCode.trim()}>
            {t('save')}
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => copyToClipboard(joinUrl, t('copied'), t('errorOccurred'))}
          >
            <Copy className="inline" size={16} /> {t('copyJoinLink')}
          </Button>
        </div>
        {save.error && <div className="mt-3"><ErrorBox error={save.error} /></div>}
      </form>
    </Card>
  );
}

function GradeColumns({ groupId, columns }: { groupId: string; columns: Gradebook['manualColumns'] }) {
  const { t } = useLang();
  const qc = useQueryClient();
  const [title, setTitle] = useState('');
  const [deleteColumn, setDeleteColumn] = useState<{ id: string; title: string } | null>(null);
  const invalidate = () => void qc.invalidateQueries({ queryKey: ['gradebook', groupId] });
  const add = useMutation({
    mutationFn: () => api(`/api/teacher/groups/${groupId}/gradebook/columns`, { body: { title } }),
    onSuccess: () => {
      setTitle('');
      toast.success(t('saved'));
      invalidate();
    },
    onError: (e) => toast.error((e as Error).message || t('errorOccurred')),
  });
  const remove = useMutation({
    mutationFn: (columnId: string) => api(`/api/teacher/groups/${groupId}/gradebook/columns/${columnId}`, { method: 'DELETE' }),
    onSuccess: () => {
      setDeleteColumn(null);
      toast.success(t('deleted'));
      invalidate();
    },
    onError: (e) => toast.error((e as Error).message || t('errorOccurred')),
  });

  return (
    <>
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <div className="min-w-0 grow">
          <Input label={t('addGradeColumn')} value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t('addGradeColumn')} />
        </div>
        <Button onClick={() => add.mutate()} disabled={!title.trim() || add.isPending}>
          <Plus className="inline" size={16} /> {t('add')}
        </Button>
      </div>
      {columns.length === 0 ? (
        <p className="mt-3 text-sm text-ink-soft">{t('noGradeColumns')}</p>
      ) : (
        <ul className="mt-3 flex flex-col divide-y divide-line">
          {columns.map((column) => (
            <li key={column.id} className="flex items-center justify-between gap-2 py-2">
              <span className="font-semibold">{column.title}</span>
              <IconButton label={`${t('delete')} ${column.title}`} onClick={() => setDeleteColumn({ id: column.id, title: column.title })} tone="danger">
                <Trash2 size={14} />
              </IconButton>
            </li>
          ))}
        </ul>
      )}
      {add.error && <div className="mt-3"><ErrorBox error={add.error} /></div>}
      <ConfirmDialog
        open={Boolean(deleteColumn)}
        onOpenChange={(next) => !next && setDeleteColumn(null)}
        title={`${t('delete')} ${deleteColumn?.title ?? ''}?`}
        confirmLabel={t('delete')}
        cancelLabel={t('cancel')}
        destructive
        onConfirm={() => deleteColumn && remove.mutate(deleteColumn.id)}
      />
    </>
  );
}

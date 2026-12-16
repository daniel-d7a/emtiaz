import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../../../lib/api';
import { localizeName, useLang, type Key } from '../../../lib/i18n';
import { Badge, Button, Card, ConfirmDialog, ErrorBox, Input, Select } from '../../../components/ui';
import type { Country } from '../../../../../shared/api';

type TaxonomyKind = 'grades' | 'semesters' | 'categories';

const TAXONOMY_LABEL: Record<TaxonomyKind, Key> = {
  grades: 'grades',
  semesters: 'semesters',
  categories: 'skills',
};

const TAXONOMY_PATH: Record<TaxonomyKind, string> = {
  grades: 'grades',
  semesters: 'semesters',
  categories: 'categories',
};

const TAXONOMY_KEY: Record<TaxonomyKind, string> = {
  grades: 'grades-list',
  semesters: 'semesters-list',
  categories: 'categories-list',
};

type TaxonomyRow = {
  id: string;
  name: string;
  nameAr?: string;
  nameEn?: string;
  country?: Country;
  displayOrder?: number;
};

export function TaxonomyTabs() {
  const { t } = useLang();
  const [kind, setKind] = useState<TaxonomyKind>('grades');
  return (
    <div>
      <div className="mb-4 flex flex-wrap gap-2">
        {(Object.keys(TAXONOMY_LABEL) as TaxonomyKind[]).map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => setKind(item)}
            className={`rounded-lg px-3 py-2 text-sm font-semibold ${kind === item ? 'bg-primary text-white' : 'border border-line'}`}
          >
            {t(TAXONOMY_LABEL[item])}
          </button>
        ))}
      </div>
      <Taxonomy key={kind} kind={kind} />
    </div>
  );
}

function buildBilingualPayload(
  kind: 'grades' | 'categories',
  name: string,
  nameAr?: string,
  nameEn?: string,
  country?: Country,
) {
  const resolvedAr = nameAr?.trim() || name.trim() || nameEn?.trim() || '';
  const resolvedEn = nameEn?.trim() || name.trim() || nameAr?.trim() || '';
  return kind === 'grades'
    ? { name: resolvedEn, nameAr: resolvedAr, nameEn: resolvedEn, country: country ?? 'OM' }
    : { name: resolvedEn, nameAr: resolvedAr, nameEn: resolvedEn };
}

function Taxonomy({ kind }: { kind: TaxonomyKind }) {
  const { t, lang } = useLang();
  const qc = useQueryClient();
  const isBilingual = kind === 'grades' || kind === 'categories';
  const [name, setName] = useState('');
  const [nameAr, setNameAr] = useState('');
  const [nameEn, setNameEn] = useState('');
  const [country, setCountry] = useState<Country>('OM');
  const [countryFilter, setCountryFilter] = useState<'ALL' | Country>('ALL');
  const [editing, setEditing] = useState<TaxonomyRow | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<TaxonomyRow | null>(null);

  const list = useQuery({
    queryKey: [TAXONOMY_KEY[kind], kind === 'grades' ? countryFilter : 'ALL'],
    queryFn: () =>
      api<TaxonomyRow[]>(
        kind === 'grades' && countryFilter !== 'ALL'
          ? `/api/admin/taxonomy/${TAXONOMY_PATH[kind]}?country=${countryFilter}`
          : `/api/admin/taxonomy/${TAXONOMY_PATH[kind]}`,
      ),
  });

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: [TAXONOMY_KEY[kind]] });
    void qc.invalidateQueries({ queryKey: [kind] });
  };

  const canAdd = isBilingual ? Boolean(nameAr.trim() || nameEn.trim() || name.trim()) : Boolean(name.trim());

  const add = useMutation({
    mutationFn: () =>
      api(`/api/admin/taxonomy/${TAXONOMY_PATH[kind]}`, {
        body: isBilingual
          ? buildBilingualPayload(kind, name, nameAr, nameEn, country)
          : { name },
      }),
    onSuccess: () => {
      setName('');
      setNameAr('');
      setNameEn('');
      toast.success(t('saved'));
      invalidate();
    },
  });

  const rename = useMutation({
    mutationFn: (item: TaxonomyRow) =>
      api(`/api/admin/taxonomy/${TAXONOMY_PATH[kind]}/${item.id}`, {
        method: 'PUT',
        body: isBilingual
          ? buildBilingualPayload(kind, item.name, item.nameAr, item.nameEn, item.country)
          : { name: item.name },
      }),
    onSuccess: () => {
      setEditing(null);
      toast.success(t('saved'));
      invalidate();
    },
  });

  const del = useMutation({
    mutationFn: (id: string) => api(`/api/admin/taxonomy/${TAXONOMY_PATH[kind]}/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success(t('deleted'));
      invalidate();
    },
  });

  return (
    <Card>
      {kind === 'grades' && (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <span className="text-sm font-semibold text-ink-soft">{t('country')}:</span>
          {(['ALL', 'OM', 'EG'] as const).map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setCountryFilter(c)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
                countryFilter === c ? 'bg-primary text-white' : 'border border-line bg-white'
              }`}
            >
              {c === 'ALL' ? t('allCountries') : c === 'OM' ? t('oman') : t('egypt')}
            </button>
          ))}
        </div>
      )}
      {isBilingual ? (
        <div className="grid gap-3 sm:grid-cols-4 sm:items-end">
          <div className={kind === 'grades' ? '' : 'sm:col-span-2'}>
            <Input
              label={t('nameAr')}
              value={nameAr}
              onChange={(e) => setNameAr(e.target.value)}
              placeholder={t('nameAr')}
            />
          </div>
          <div className={kind === 'grades' ? '' : 'sm:col-span-1'}>
            <Input
              label={t('nameEn')}
              value={nameEn}
              onChange={(e) => setNameEn(e.target.value)}
              placeholder={t('nameEn')}
              dir="ltr"
            />
          </div>
          {kind === 'grades' && (
            <Select label={t('country')} value={country} onChange={(e) => setCountry(e.target.value as Country)}>
              <option value="OM">{t('oman')} (OM)</option>
              <option value="EG">{t('egypt')} (EG)</option>
            </Select>
          )}
          <Button onClick={() => add.mutate()} disabled={!canAdd}>
            <Plus className="inline" size={16} /> {t('add')}
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="grow">
            <Input label={t(TAXONOMY_LABEL[kind])} value={name} onChange={(e) => setName(e.target.value)} placeholder={t('name')} />
          </div>
          <Button onClick={() => add.mutate()} disabled={!name.trim()}>
            <Plus className="inline" size={16} /> {t('add')}
          </Button>
        </div>
      )}
      {add.error && <ErrorBox error={add.error} />}
      {rename.error && <ErrorBox error={rename.error} />}
      <ul className="mt-4 flex flex-col divide-y divide-line">
        {list.data?.map((item) => (
          <li key={item.id} className="flex items-center justify-between gap-3 py-2">
            {editing?.id === item.id ? (
              isBilingual ? (
                <div className="flex grow flex-wrap items-center gap-2">
                  <Input
                    value={editing.nameAr ?? ''}
                    onChange={(e) => setEditing({ ...editing, nameAr: e.target.value })}
                    placeholder={t('nameAr')}
                    aria-label={t('nameAr')}
                  />
                  <Input
                    value={editing.nameEn ?? ''}
                    onChange={(e) => setEditing({ ...editing, nameEn: e.target.value, name: e.target.value })}
                    placeholder={t('nameEn')}
                    aria-label={t('nameEn')}
                    dir="ltr"
                  />
                  {kind === 'grades' && (
                    <Select
                      value={editing.country ?? 'OM'}
                      onChange={(e) => setEditing({ ...editing, country: e.target.value as Country })}
                      aria-label={t('country')}
                    >
                      <option value="OM">{t('oman')} (OM)</option>
                      <option value="EG">{t('egypt')} (EG)</option>
                    </Select>
                  )}
                  <Button
                    onClick={() => rename.mutate(editing)}
                    disabled={(!editing.nameAr?.trim() && !editing.nameEn?.trim() && !editing.name.trim()) || rename.isPending}
                  >
                    {t('save')}
                  </Button>
                  <Button variant="ghost" onClick={() => setEditing(null)}>{t('cancel')}</Button>
                </div>
              ) : (
                <div className="flex grow items-center gap-2">
                  <Input
                    value={editing.name}
                    onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                    aria-label={t('edit')}
                  />
                  <Button onClick={() => rename.mutate(editing)} disabled={!editing.name.trim() || rename.isPending}>
                    {t('save')}
                  </Button>
                  <Button variant="ghost" onClick={() => setEditing(null)}>{t('cancel')}</Button>
                </div>
              )
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  {kind === 'grades' && item.country && (
                    <Badge tone={item.country === 'EG' ? 'secondary' : 'primary'}>{item.country}</Badge>
                  )}
                  <span className="font-semibold">{localizeName(item, lang)}</span>
                  {isBilingual && item.nameAr && item.nameEn && (
                    <span className="text-xs text-ink-soft" dir="ltr">
                      ({lang === 'ar' ? item.nameEn : item.nameAr})
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-3 text-ink-soft">
                  <button
                    onClick={() =>
                      setEditing({
                        id: item.id,
                        name: item.name,
                        nameAr: item.nameAr ?? item.name,
                        nameEn: item.nameEn ?? item.name,
                        country: item.country ?? 'OM',
                      })
                    }
                    aria-label={`${t('edit')} ${localizeName(item, lang)}`}
                    title={t('edit')}
                    className="hover:text-primary"
                  >
                    <Pencil size={14} />
                  </button>
                  <button
                    onClick={() => setDeleteTarget(item)}
                    aria-label={`${t('delete')} ${localizeName(item, lang)}`}
                    title={t('delete')}
                    className="hover:text-danger"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </>
            )}
          </li>
        ))}
        {list.data?.length === 0 && <li className="py-2 text-ink-soft">—</li>}
      </ul>
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(next) => !next && setDeleteTarget(null)}
        title={`${t('delete')} ${deleteTarget ? localizeName(deleteTarget, lang) : ''}?`}
        confirmLabel={t('delete')}
        cancelLabel={t('cancel')}
        destructive
        onConfirm={() => deleteTarget && del.mutate(deleteTarget.id)}
      />
    </Card>
  );
}

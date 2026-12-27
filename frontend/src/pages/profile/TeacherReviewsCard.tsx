import { useState } from 'react';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check, EyeOff, Plus, Star, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { reviewsApi, type TeacherReviewStatus } from '../../lib/api';
import { formatDateTime, useLang } from '../../lib/i18n';
import { Button, Card, ErrorBox, IconButton, Input } from '../../components/ui';

const REVIEWS_PER_PAGE = 10;

export function TeacherReviewsCard() {
  const { t, lang } = useLang();
  const qc = useQueryClient();
  const [showAdd, setShowAdd] = useState(false);
  const [authorName, setAuthorName] = useState('');
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [page, setPage] = useState(1);

  const reviewsQ = useQuery({
    queryKey: ['teacher-reviews', page],
    queryFn: () => reviewsApi.listTeacherReviews({ page, limit: REVIEWS_PER_PAGE }),
    placeholderData: keepPreviousData,
  });

  const addMut = useMutation({
    mutationFn: () =>
      reviewsApi.createTeacherReview({
        authorName: authorName.trim(),
        rating,
        comment: comment.trim(),
      }),
    onSuccess: () => {
      toast.success(t('saved'));
      setAuthorName('');
      setRating(5);
      setComment('');
      setShowAdd(false);
      void qc.invalidateQueries({ queryKey: ['teacher-reviews'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const modMut = useMutation({
    mutationFn: ({ id, status }: { id: string; status: TeacherReviewStatus }) =>
      reviewsApi.moderateReview(id, { status }),
    onSuccess: () => {
      toast.success(t('saved'));
      void qc.invalidateQueries({ queryKey: ['teacher-reviews'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const delMut = useMutation({
    mutationFn: (id: string) => reviewsApi.deleteReview(id),
    onSuccess: () => {
      toast.success(t('deleted'));
      void qc.invalidateQueries({ queryKey: ['teacher-reviews'] });
    },
    onError: (err: Error) => toast.error(err.message),
  });

  const reviews = reviewsQ.data?.items ?? [];
  const pagination = reviewsQ.data?.pagination ?? {
    page,
    limit: REVIEWS_PER_PAGE,
    total: reviews.length,
    totalPages: 1,
  };

  return (
    <Card className="w-full">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold">{t('reviewsManagement')}</h2>
        <Button type="button" variant="ghost" onClick={() => setShowAdd((v) => !v)}>
          <Plus size={15} /> {t('addTestimonial')}
        </Button>
      </div>

      {showAdd && (
        <div className="mb-4 space-y-3 rounded-xl border border-line bg-surface-tint p-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label={t('reviewerName')}
              value={authorName}
              onChange={(e) => setAuthorName(e.target.value)}
            />
            <label className="block">
              <span className="mb-1 block text-sm font-semibold text-ink-soft">
                {t('yourRating')}
              </span>
              <div className="flex items-center gap-1 pt-2">
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    onClick={() => setRating(star)}
                    className="p-0.5"
                    aria-label={`${star}`}
                  >
                    <Star
                      size={22}
                      className={
                        star <= rating
                          ? 'fill-amber-400 text-amber-400'
                          : 'text-line'
                      }
                    />
                  </button>
                ))}
              </div>
            </label>
          </div>
          <label className="block">
            <span className="mb-1 block text-sm font-semibold text-ink-soft">
              {t('reviewComment')}
            </span>
            <textarea
              className="w-full rounded-xl border border-line bg-white px-3 py-2 text-sm"
              rows={3}
              maxLength={1000}
              value={comment}
              onChange={(e) => setComment(e.target.value)}
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="ghost" onClick={() => setShowAdd(false)}>
              {t('cancel')}
            </Button>
            <Button
              type="button"
              disabled={!authorName.trim() || !comment.trim() || addMut.isPending}
              onClick={() => addMut.mutate()}
            >
              {t('save')}
            </Button>
          </div>
        </div>
      )}

      {reviewsQ.error && <ErrorBox error={reviewsQ.error} />}

      {reviews.length === 0 ? (
        <p className="text-sm text-ink-soft">{t('noReviewsYet')}</p>
      ) : (
        <div className="flex w-full flex-col gap-3">
          {reviews.map((rev) => (
            <div
              key={rev.id}
              className="w-full rounded-xl border border-line bg-white p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <span className="font-bold text-ink">{rev.authorName}</span>
                  <span className="inline-flex items-center gap-0.5 text-amber-500">
                    {Array.from({ length: rev.rating }).map((_, idx) => (
                      <Star key={idx} size={13} className="fill-amber-400 text-amber-400" />
                    ))}
                  </span>
                  {rev.verified && (
                    <span className="text-xs font-medium text-primary">
                      · {t('verifiedStudent')}
                    </span>
                  )}
                  <span
                    className={`text-xs font-semibold ${
                      rev.status === 'APPROVED'
                        ? 'text-primary'
                        : rev.status === 'PENDING'
                          ? 'text-secondary'
                          : 'text-ink-soft'
                    }`}
                  >
                    ·{' '}
                    {rev.status === 'APPROVED'
                      ? t('reviewStatusApproved')
                      : rev.status === 'PENDING'
                        ? t('reviewStatusPending')
                        : t('reviewStatusHidden')}
                  </span>
                </div>
                <span className="text-xs text-ink-soft">
                  {formatDateTime(rev.createdAt, lang)}
                </span>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-ink">{rev.comment}</p>
              <div className="mt-3 flex items-center justify-end gap-1 border-t border-line/60 pt-2">
                {rev.status !== 'APPROVED' && (
                  <IconButton
                    label={t('approveReview')}
                    disabled={modMut.isPending}
                    onClick={() => modMut.mutate({ id: rev.id, status: 'APPROVED' })}
                  >
                    <Check size={16} />
                  </IconButton>
                )}
                {rev.status !== 'HIDDEN' && (
                  <IconButton
                    label={t('hideReview')}
                    disabled={modMut.isPending}
                    onClick={() => modMut.mutate({ id: rev.id, status: 'HIDDEN' })}
                  >
                    <EyeOff size={16} />
                  </IconButton>
                )}
                <IconButton
                  label={t('delete')}
                  tone="danger"
                  disabled={delMut.isPending}
                  onClick={() => delMut.mutate(rev.id)}
                >
                  <Trash2 size={16} />
                </IconButton>
              </div>
            </div>
          ))}

          {pagination.totalPages > 1 && (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-sm">
              <span className="tabular-nums text-ink-soft">
                {t('pageOf')} {pagination.page} / {Math.max(1, pagination.totalPages)}
              </span>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="ghost"
                  className="!min-h-9 !px-3 whitespace-nowrap"
                  disabled={pagination.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  {t('prevPage')}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  className="!min-h-9 !px-3 whitespace-nowrap"
                  disabled={pagination.page >= Math.max(1, pagination.totalPages)}
                  onClick={() => setPage((p) => p + 1)}
                >
                  {t('nextPage')}
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}

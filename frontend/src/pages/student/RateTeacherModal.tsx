import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Star } from 'lucide-react';
import { toast } from 'sonner';
import { reviewsApi } from '../../lib/api';
import { useLang } from '../../lib/i18n';
import { Badge, Button, Dialog, ErrorBox } from '../../components/ui';
import type { TeacherReviewItem } from '../../../../shared/api';

type RateTeacherModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  teacherId: string;
  teacherName: string;
  existingReview: TeacherReviewItem | null;
};

export function RateTeacherModal({
  open,
  onOpenChange,
  teacherId,
  teacherName,
  existingReview,
}: RateTeacherModalProps) {
  const { t } = useLang();
  const qc = useQueryClient();
  const [rating, setRating] = useState(existingReview?.rating ?? 5);
  const [comment, setComment] = useState(existingReview?.comment ?? '');
  const [hoveredRating, setHoveredRating] = useState<number | null>(null);

  useEffect(() => {
    if (open) {
      setRating(existingReview?.rating ?? 5);
      setComment(existingReview?.comment ?? '');
      setHoveredRating(null);
    }
  }, [open, existingReview]);

  const submitMut = useMutation({
    mutationFn: () =>
      reviewsApi.submitStudentReview(teacherId, {
        rating,
        comment: comment.trim(),
      }),
    onSuccess: () => {
      toast.success(t('reviewSubmittedPending'));
      void qc.invalidateQueries({ queryKey: ['student-reviewable-teachers'] });
      onOpenChange(false);
    },
    onError: (err: Error) => toast.error(err.message || t('errorOccurred')),
  });

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      submitMut.reset();
    }
    onOpenChange(nextOpen);
  };

  const displayRating = hoveredRating ?? rating;
  const canSubmit = comment.trim().length > 0 && !submitMut.isPending;

  const statusTone = existingReview?.status === 'APPROVED'
    ? 'primary'
    : existingReview?.status === 'PENDING'
      ? 'secondary'
      : 'neutral';

  const statusLabel = existingReview?.status === 'APPROVED'
    ? t('reviewStatusApproved')
    : existingReview?.status === 'PENDING'
      ? t('reviewStatusPending')
      : t('reviewStatusHidden');

  return (
    <Dialog
      open={open}
      onOpenChange={handleOpenChange}
      title={existingReview ? t('editReview') : t('rateTeacher')}
      description={teacherName}
      footer={
        <>
          <Button variant="ghost" onClick={() => handleOpenChange(false)}>
            {t('cancel')}
          </Button>
          <Button
            type="submit"
            form="rate-teacher-form"
            disabled={!canSubmit}
          >
            {submitMut.isPending ? '…' : t('submitReview')}
          </Button>
        </>
      }
    >
      <form
        id="rate-teacher-form"
        className="flex flex-col gap-4"
        onSubmit={(e) => {
          e.preventDefault();
          if (canSubmit) submitMut.mutate();
        }}
      >
        {existingReview && (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-background px-3.5 py-2.5 text-sm">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-ink-soft">{t('yourReview')}:</span>
              <span className="inline-flex items-center gap-0.5 tabular-nums font-bold text-ink">
                <Star size={14} className="fill-amber-400 text-amber-400" />
                {existingReview.rating}/5
              </span>
            </div>
            <Badge tone={statusTone}>{statusLabel}</Badge>
          </div>
        )}

        <div>
          <span className="mb-2 block text-sm font-semibold text-ink-soft">
            {t('yourRating')}
          </span>
          <div
            className="flex items-center gap-1.5"
            onMouseLeave={() => setHoveredRating(null)}
          >
            {[1, 2, 3, 4, 5].map((star) => (
              <button
                key={star}
                type="button"
                aria-label={`${star}/5`}
                aria-pressed={rating === star}
                onMouseEnter={() => setHoveredRating(star)}
                onClick={() => setRating(star)}
                className="flex h-11 w-11 items-center justify-center rounded-xl border border-line bg-white transition hover:border-amber-300 hover:bg-amber-50/60"
              >
                <Star
                  size={22}
                  className={
                    star <= displayRating
                      ? 'fill-amber-400 text-amber-400'
                      : 'text-line'
                  }
                />
              </button>
            ))}
            <span className="ms-2 text-sm font-bold tabular-nums text-ink">
              {rating}/5
            </span>
          </div>
        </div>

        <label className="flex flex-col gap-1.5">
          <span className="text-sm font-semibold text-ink-soft">{t('reviewComment')}</span>
          <textarea
            className="min-h-28 w-full rounded-xl border border-line bg-white px-3 py-2.5 text-sm outline-none focus:border-primary"
            rows={4}
            maxLength={1000}
            placeholder={t('reviewComment')}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
          />
          <span className="text-end text-xs tabular-nums text-ink-soft">
            {comment.length}/1000
          </span>
        </label>

        {submitMut.error && <ErrorBox error={submitMut.error} />}
      </form>
    </Dialog>
  );
}

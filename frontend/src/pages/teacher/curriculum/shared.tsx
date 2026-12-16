import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../../../lib/api';
import { useLang } from '../../../lib/i18n';

export function swap<T>(arr: T[], i: number, dir: -1 | 1): T[] {
  const j = i + dir;
  if (j < 0 || j >= arr.length) return arr;
  const next = [...arr];
  [next[i], next[j]] = [next[j], next[i]];
  return next;
}

export function Collapse({ open, children }: { open: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.inert = !open;
  }, [open]);
  return (
    <div className={`grid transition-[grid-template-rows] duration-200 ease-out motion-reduce:transition-none ${open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}>
      <div ref={ref} className="overflow-hidden">{children}</div>
    </div>
  );
}

export function QuizOrderButtons({ courseId, quizId, canUp, canDown }: {
  courseId: string;
  quizId: string;
  canUp: boolean;
  canDown: boolean;
}) {
  const { t } = useLang();
  const qc = useQueryClient();
  const move = useMutation({
    mutationFn: (direction: 'up' | 'down') =>
      api(`/api/teacher/quizzes/${quizId}/move`, {
        method: 'PUT',
        body: { direction },
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['teacher-curriculum', courseId] });
    },
    onError: (e) => toast.error((e as Error).message || t('errorOccurred')),
  });
  return (
    <span className="flex items-center gap-0.5">
      <button
        type="button"
        aria-label={t('moveUp')}
        title={t('moveUp')}
        disabled={!canUp || move.isPending}
        onClick={() => move.mutate('up')}
        className="text-ink-soft hover:text-primary disabled:opacity-30"
      >
        <ChevronUp size={14} />
      </button>
      <button
        type="button"
        aria-label={t('moveDown')}
        title={t('moveDown')}
        disabled={!canDown || move.isPending}
        onClick={() => move.mutate('down')}
        className="text-ink-soft hover:text-primary disabled:opacity-30"
      >
        <ChevronDown size={14} />
      </button>
    </span>
  );
}

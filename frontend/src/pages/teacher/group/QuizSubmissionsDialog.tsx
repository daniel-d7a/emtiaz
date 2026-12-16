import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '../../../lib/api';
import { useLang } from '../../../lib/i18n';
import { Badge, Button, Card, Dialog, ErrorBox, Input, Loading } from '../../../components/ui';
import type { TeacherQuizSubmissions } from '../../../../../shared/api';

export function QuizSubmissionsDialog({ groupId, quizId, title, onClose }: {
  groupId: string;
  quizId: string;
  title: string;
  onClose: () => void;
}) {
  const { t } = useLang();
  const qc = useQueryClient();
  const { data, isLoading, error } = useQuery({
    queryKey: ['quiz-submissions', groupId, quizId],
    queryFn: () => api<TeacherQuizSubmissions>(`/api/teacher/groups/${groupId}/quizzes/${quizId}/submissions`),
  });
  const [grades, setGrades] = useState<Record<string, Record<string, string>>>({});
  useEffect(() => {
    if (!data) return;
    setGrades(Object.fromEntries(
      data.submissions.map((submission) => [
        submission.id,
        Object.fromEntries(
          Object.entries(submission.writtenGrades ?? {}).map(([questionId, value]) => [questionId, String(value)]),
        ),
      ]),
    ));
  }, [data]);
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['quiz-submissions', groupId, quizId] });
    void qc.invalidateQueries({ queryKey: ['gradebook', groupId] });
  };
  const grade = useMutation({
    mutationFn: ({ attemptId, values }: { attemptId: string; values: Record<string, number> }) =>
      api(`/api/teacher/quiz-attempts/${attemptId}/grade`, { method: 'PUT', body: { grades: values } }),
    onSuccess: () => {
      toast.success(t('saved'));
      invalidate();
    },
    onError: (e) => toast.error((e as Error).message || t('errorOccurred')),
  });

  return (
    <Dialog
      open
      onOpenChange={(next) => !next && onClose()}
      title={`${t('submissions')}: ${title}`}
      className="!max-w-4xl"
    >
      <div className="flex max-h-[70vh] flex-col gap-3 overflow-y-auto">
        {isLoading ? <Loading /> : error ? <ErrorBox error={error} /> : !data ? null : data.submissions.length === 0 ? (
          <p className="text-sm text-ink-soft">{t('noSubmissions')}</p>
        ) : data.submissions.map((submission) => {
          const written = data.questions.filter((q) => q.questionType === 'WRITTEN');
          const values = grades[submission.id] ?? {};
          return (
            <Card key={submission.id} className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold">{submission.student.name}</span>
                <span className="flex items-center gap-2 text-sm text-ink-soft">
                  {submission.pending && <Badge>{t('pending')}</Badge>}
                  <span className="tabular-nums">{submission.score}/{submission.maxScore}</span>
                </span>
              </div>
              {data.questions.map((question) => (
                <div key={question.id} className="flex flex-col gap-1 border-t border-line pt-2">
                  <p className="text-sm font-semibold">{question.prompt}</p>
                  <p className="text-sm text-ink-soft">{submission.answers[question.id] || t('notAnswered')}</p>
                  {question.questionType === 'WRITTEN' && (
                    <Input
                      label={`${t('grade')} (0 - ${question.points ?? 10})`}
                      type="number"
                      min={0}
                      max={question.points ?? 10}
                      value={values[question.id] ?? ''}
                      onChange={(e) =>
                        setGrades((current) => ({
                          ...current,
                          [submission.id]: { ...current[submission.id], [question.id]: e.target.value },
                        }))
                      }
                    />
                  )}
                </div>
              ))}
              {written.length > 0 && (
                <Button
                  className="self-start"
                  disabled={grade.isPending || written.some((q) => values[q.id] === undefined || values[q.id] === '')}
                  onClick={() =>
                    grade.mutate({
                      attemptId: submission.id,
                      values: Object.fromEntries(written.map((q) => [q.id, Number(values[q.id])])),
                    })
                  }
                >
                  {t('saveGrades')}
                </Button>
              )}
            </Card>
          );
        })}
      </div>
    </Dialog>
  );
}

import { useState } from 'react';
import { useLocation, useParams } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '../../lib/api';
import { teacherCurriculumQuery } from '../../lib/queries';
import { useLang } from '../../lib/i18n';
import { Button, Card, ErrorBox, Input, Loading, Page, StatCard } from '../../components/ui';
import { ModuleCard } from './curriculum/ModuleCard';
import { QuizBuilder } from './curriculum/QuizBuilder';
import { QuizOrderButtons, swap } from './curriculum/shared';

export default function TeacherCurriculum() {
  const { courseId } = useParams({ from: '/teacher/courses/$courseId/curriculum' });
  const { t } = useLang();
  const qc = useQueryClient();
  const location = useLocation() as { state?: { lessonId?: string } };

  const { data, isLoading, error } = useQuery(teacherCurriculumQuery(courseId));
  const invalidate = () => void qc.invalidateQueries({ queryKey: ['teacher-curriculum', courseId] });

  const [moduleName, setModuleName] = useState('');
  const addModule = useMutation({
    mutationFn: () => api(`/api/teacher/courses/${courseId}/modules`, { body: { title: moduleName } }),
    onSuccess: () => {
      setModuleName('');
      toast.success(t('saved'));
      invalidate();
    },
    onError: (e) => toast.error((e as Error).message || t('errorOccurred')),
  });
  const reorderModules = useMutation({
    mutationFn: (moduleIds: string[]) =>
      api(`/api/teacher/courses/${courseId}/modules/reorder`, { method: 'PUT', body: { moduleIds } }),
    onSuccess: () => {
      toast.success(t('saved'));
      invalidate();
    },
    onError: (e) => toast.error((e as Error).message || t('errorOccurred')),
  });

  const modules = data?.modules ?? [];
  const lessonCount = modules.reduce((total, mod) => total + mod.lessons.length, 0);
  const quizCount = [
    ...(data?.quizzes ?? []),
    ...modules.flatMap((mod) => [
      ...mod.quizzes,
      ...mod.lessons.flatMap((lesson) => lesson.quizzes),
    ]),
  ].length;

  return (
    <Page title={t('curriculum')} wide>
      {isLoading ? <Loading /> : error ? <ErrorBox error={error} /> : (
        <div className="flex flex-col gap-6">
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard label={t('modules')} value={modules.length} />
            <StatCard label={t('lessons')} value={lessonCount} />
            <StatCard label={t('quizzes')} value={quizCount} />
          </div>
          {data && (
            <Card className="flex flex-col gap-3">
              <span className="font-bold">{t('finalQuiz')}</span>
              {data.quizzes.length === 0 && (
                <p className="text-sm text-ink-soft">{t('noQuiz')}</p>
              )}
              {data.quizzes.map((quiz, index) => (
                <div key={quiz.id} className="flex flex-wrap items-center justify-between gap-2">
                  <span className="min-w-0 truncate text-sm font-semibold">{quiz.title}</span>
                  <span className="flex items-center gap-1">
                    <QuizOrderButtons
                      courseId={courseId}
                      quizId={quiz.id}
                      canUp={index > 0}
                      canDown={index < data.quizzes.length - 1}
                    />
                    <QuizBuilder
                      courseId={courseId}
                      targetType="course"
                      targetId={courseId}
                      existing={quiz}
                    />
                  </span>
                </div>
              ))}
              <div>
                <QuizBuilder courseId={courseId} targetType="course" targetId={courseId} />
              </div>
            </Card>
          )}
          {modules.map((mod, mi) => (
            <ModuleCard
              key={mod.id}
              mod={mod}
              courseId={courseId}
              focusLessonId={location.state?.lessonId}
              canUp={mi > 0}
              canDown={mi < modules.length - 1}
              moving={reorderModules.isPending}
              onMoveModule={(dir) => reorderModules.mutate(swap(modules.map((m) => m.id), mi, dir))}
            />
          ))}

          <Card>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="grow">
                <Input label={t('newModule')} value={moduleName} onChange={(e) => setModuleName(e.target.value)} placeholder={t('modules')} />
              </div>
              <Button onClick={() => addModule.mutate()} disabled={!moduleName || addModule.isPending}>
                <Plus className="inline" size={18} /> {t('add')}
              </Button>
            </div>
            {addModule.error && <ErrorBox error={addModule.error} />}
          </Card>
        </div>
      )}
    </Page>
  );
}

import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from '../../../lib/api';
import { pacingQuery } from '../../../lib/queries';
import { useLang } from '../../../lib/i18n';
import { Button, Card, ErrorBox, Loading, Select } from '../../../components/ui';
import type { TeacherAttendance } from '../../../../../shared/api';

export function AttendanceTab({ groupId }: { groupId: string }) {
  const { t } = useLang();
  const qc = useQueryClient();
  const { data: pacing, isLoading, error } = useQuery(pacingQuery(groupId));
  const lessons = pacing?.lessons ?? [];
  const [lessonId, setLessonId] = useState('');
  const [marks, setMarks] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (!lessonId && lessons[0]) setLessonId(lessons[0].id);
  }, [lessonId, lessons]);

  const attendance = useQuery({
    queryKey: ['attendance', groupId, lessonId],
    queryFn: () => api<TeacherAttendance>(`/api/teacher/groups/${groupId}/lessons/${lessonId}/attendance`),
    enabled: Boolean(lessonId),
  });

  useEffect(() => {
    if (!attendance.data) return;
    setMarks(
      Object.fromEntries(
        attendance.data.students
          .filter((student) => student.isPresent !== null)
          .map((student) => [student.studentId, student.isPresent as boolean]),
      ),
    );
  }, [attendance.data]);

  const save = useMutation({
    mutationFn: () =>
      api(`/api/teacher/groups/${groupId}/lessons/${lessonId}/attendance`, {
        method: 'PUT',
        body: {
          records: Object.entries(marks).map(([studentId, isPresent]) => ({ studentId, isPresent })),
        },
      }),
    onSuccess: () => {
      toast.success(t('saved'));
      void qc.invalidateQueries({ queryKey: ['attendance', groupId, lessonId] });
      void qc.invalidateQueries({ queryKey: ['group-stats', groupId] });
    },
    onError: (e) => toast.error((e as Error).message || t('errorOccurred')),
  });

  if (isLoading) return <Loading />;
  if (error) return <ErrorBox error={error} />;

  return (
    <Card>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-56 flex-1">
          <Select
            label={t('selectLesson')}
            value={lessonId}
            onChange={(e) => setLessonId(e.target.value)}
          >
            {lessons.map((lesson) => (
              <option key={lesson.id} value={lesson.id}>{lesson.title}</option>
            ))}
          </Select>
        </div>
        {attendance.data && attendance.data.students.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <Button
              variant="ghost"
              className="!min-h-9 !px-3"
              onClick={() =>
                setMarks(Object.fromEntries(attendance.data!.students.map((student) => [student.studentId, true])))
              }
            >
              {t('markAllPresent')}
            </Button>
            <Button onClick={() => save.mutate()} disabled={save.isPending || Object.keys(marks).length === 0}>
              {t('save')}
            </Button>
          </div>
        )}
      </div>

      {lessons.length === 0 ? (
        <p className="mt-4 text-sm text-ink-soft">{t('noLatestLesson')}</p>
      ) : !lessonId ? (
        <p className="mt-4 text-sm text-ink-soft">{t('attendanceHint')}</p>
      ) : attendance.isLoading ? (
        <div className="mt-4"><Loading /></div>
      ) : attendance.error ? (
        <div className="mt-4"><ErrorBox error={attendance.error} /></div>
      ) : attendance.data && attendance.data.students.length === 0 ? (
        <p className="mt-4 text-sm text-ink-soft">{t('noStudentsRoster')}</p>
      ) : (
        <ul className="mt-4 flex flex-col divide-y divide-line">
          {attendance.data?.students.map((student) => {
            const mark = marks[student.studentId];
            return (
              <li key={student.studentId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span className="font-semibold">{student.name}</span>
                <span className="flex gap-2">
                  <button
                    type="button"
                    aria-pressed={mark === true}
                    onClick={() => setMarks((prev) => ({ ...prev, [student.studentId]: true }))}
                    className={`min-h-8 rounded-full px-3 py-1 text-xs font-bold ${mark === true ? 'bg-primary text-white' : 'bg-line text-ink-soft'}`}
                  >
                    {t('present')}
                  </button>
                  <button
                    type="button"
                    aria-pressed={mark === false}
                    onClick={() => setMarks((prev) => ({ ...prev, [student.studentId]: false }))}
                    className={`min-h-8 rounded-full px-3 py-1 text-xs font-bold ${mark === false ? 'bg-danger text-white' : 'bg-line text-ink-soft'}`}
                  >
                    {t('absent')}
                  </button>
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {save.error && <div className="mt-3"><ErrorBox error={save.error} /></div>}
    </Card>
  );
}

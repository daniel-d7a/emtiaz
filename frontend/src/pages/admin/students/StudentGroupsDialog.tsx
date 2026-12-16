import { useQuery } from '@tanstack/react-query';
import { UserRound, Users } from 'lucide-react';
import { api } from '../../../lib/api';
import { useLang } from '../../../lib/i18n';
import { Badge, Button, Dialog, Loading } from '../../../components/ui';
import { formatStudentDate, type StudentProfile, type StudentRow } from './types';

export function StudentGroupsDialog({
  student,
  onClose,
  onOpenProfile,
}: {
  student: StudentRow;
  onClose: () => void;
  onOpenProfile: () => void;
}) {
  const { t, lang } = useLang();
  const profile = useQuery({
    queryKey: ['admin-student-profile', student.id],
    queryFn: () => api<StudentProfile>(`/api/admin/students/${student.id}`),
  });

  const detailedGroups = profile.data?.groups;

  return (
    <Dialog
      open
      onOpenChange={(next) => !next && onClose()}
      title={`${t('studentGroups')} — ${student.name}`}
      className="max-w-lg"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <Button
            variant="ghost"
            onClick={() => {
              onClose();
              onOpenProfile();
            }}
          >
            <UserRound size={16} />
            <span>{t('manageEnrollments')}</span>
          </Button>
          <Button variant="secondary" onClick={onClose}>
            {t('close')}
          </Button>
        </div>
      }
    >
      <div className="max-h-[60vh] overflow-y-auto pe-1">
        <div className="mb-3 rounded-xl border border-line bg-surface-subtle p-3 text-xs text-ink-soft">
          <p className="font-semibold text-ink">{student.name}</p>
          <p dir="ltr" className="mt-0.5">
            {student.email} {student.phoneNumber ? `· ${student.phoneNumber}` : ''}
          </p>
        </div>

        {profile.isLoading && !student.enrollments.length ? (
          <Loading />
        ) : detailedGroups && detailedGroups.length > 0 ? (
          <div className="flex flex-col gap-2.5">
            {detailedGroups.map((g) => (
              <div
                key={g.groupId}
                className="flex flex-col gap-1.5 rounded-xl border border-line bg-surface p-3 transition hover:border-primary/40"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="font-semibold text-ink">{g.courseTitle}</p>
                  <Badge tone="primary">{g.groupName}</Badge>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs text-ink-soft">
                  {g.teacherName && (
                    <span>
                      {t('teacher')}: <span className="font-semibold text-ink">{g.teacherName}</span>
                    </span>
                  )}
                  {g.attendancePercent !== undefined && (
                    <span>
                      {t('attendance')}: <strong className="tabular-nums text-ink">{g.attendancePercent}%</strong>
                    </span>
                  )}
                  {g.joinedAt && (
                    <span>
                      {t('enrolled')} {formatStudentDate(g.joinedAt, lang)}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        ) : student.enrollments.length > 0 ? (
          <div className="flex flex-col gap-2.5">
            {student.enrollments.map((e, idx) => (
              <div
                key={`${e.courseId}-${e.groupName}-${idx}`}
                className="flex items-center justify-between gap-2 rounded-xl border border-line bg-surface p-3"
              >
                <div>
                  <p className="font-semibold text-ink">{e.courseTitle}</p>
                  <p className="text-xs text-ink-soft">
                    {t('group')}: {e.groupName}
                  </p>
                </div>
                <Badge tone="primary">{e.groupName}</Badge>
              </div>
            ))}
          </div>
        ) : (
          <div className="py-8 text-center text-sm text-ink-soft">
            <Users size={32} className="mx-auto mb-2 text-ink-soft/40" />
            <p>{t('notEnrolledYet')}</p>
          </div>
        )}
      </div>
    </Dialog>
  );
}

export type StudentRow = {
  id: string;
  name: string;
  email: string;
  phoneNumber: string | null;
  gradeId: string | null;
  isActive: boolean;
  createdAt: string;
  deletedAt: string | null;
  enrollments: Array<{ groupName: string; courseTitle: string; courseId: string }>;
};

export type GroupOption = {
  id: string;
  name: string;
  courseTitle: string;
  deletedAt: string | null;
};

export type StudentProfile = StudentRow & {
  gradeName: string | null;
  parents: Array<{ id: string; name: string; email: string; phoneNumber: string | null }>;
  groups: Array<{
    groupId: string;
    groupName: string;
    courseId: string;
    courseTitle: string;
    teacherId: string;
    teacherName: string;
    joinedAt: string;
    attendancePercent: number;
  }>;
  quiz: { attempts: number; averagePercent: number };
};

export function formatStudentDate(value: string, lang: 'ar' | 'en') {
  return new Date(value).toLocaleDateString(lang === 'ar' ? 'ar-OM' : 'en-GB');
}

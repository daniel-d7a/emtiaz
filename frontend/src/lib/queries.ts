import { api } from './api';
import type {
  StudentCurriculum,
  StudentHome,
  TeacherCourse,
  TeacherCurriculum,
  TeacherPacing,
  TeacherStats,
} from '../../../shared/api';

export type AdminOverview = {
  totalTeachers: number;
  totalStudents: number;
  totalCourses: number;
  academicCourses: number;
  generalCourses: number;
  totalGroups: number;
  activeGroups: number;
};

export const teacherCoursesQuery = {
  queryKey: ['teacher-courses'] as const,
  queryFn: () => api<TeacherCourse[]>('/api/teacher/courses'),
};

export const teacherStatsQuery = {
  queryKey: ['teacher-stats'] as const,
  queryFn: () => api<TeacherStats>('/api/teacher/stats'),
};

export const pacingQuery = (groupId: string) => ({
  queryKey: ['pacing', groupId] as const,
  queryFn: () => api<TeacherPacing>(`/api/teacher/groups/${groupId}/pacing`),
});

export const teacherCurriculumQuery = (courseId: string) => ({
  queryKey: ['teacher-curriculum', courseId] as const,
  queryFn: () => api<TeacherCurriculum>(`/api/teacher/courses/${courseId}/curriculum`),
});

export const studentHomeQuery = {
  queryKey: ['student-home'] as const,
  queryFn: () => api<StudentHome>('/api/student/home'),
};

export const studentCurriculumQuery = (groupId: string) => ({
  queryKey: ['curriculum', groupId] as const,
  queryFn: () => api<StudentCurriculum>(`/api/student/groups/${groupId}/curriculum`),
});

export const adminOverviewQuery = {
  queryKey: ['admin-overview'] as const,
  queryFn: () => api<AdminOverview>('/api/admin/overview'),
};

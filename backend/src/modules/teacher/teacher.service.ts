import { Injectable } from '@nestjs/common';
import type {
  CreateHomeworkDto,
  GradeHomeworkSubmissionDto,
  GradeItem,
  HomeworkRosterSummaryDto,
  HomeworkSubmissionDto,
  SetGroupHomeworkAccessDto,
  UpdateHomeworkDto,
} from '../../../shared/api';
import { genJoinCode } from '../../lib/group-join';
import type { TeacherActor } from './teacher-access';
import { TeacherCoursesService } from './teacher-courses.service';
import { TeacherAssessmentsService, type QuizPayload } from './teacher-assessments.service';
import {
  JOB_BULK_ENROLLMENT_NOTIFY,
  JOB_GROUP_ANNOUNCEMENT,
  TeacherGroupsService,
} from './teacher-groups.service';
import { TeacherGradebookService } from './teacher-gradebook.service';

export { genJoinCode, JOB_GROUP_ANNOUNCEMENT, JOB_BULK_ENROLLMENT_NOTIFY };

/** Facade composing teacher courses, assessments, groups, and gradebook services. */
@Injectable()
export class TeacherService {
  constructor(
    private readonly courses: TeacherCoursesService,
    private readonly assessments: TeacherAssessmentsService,
    private readonly groups: TeacherGroupsService,
    private readonly gradebookService: TeacherGradebookService,
  ) {}

  homeStats(teacherId: string) {
    return this.courses.homeStats(teacherId);
  }

  listCourses(teacherId: string) {
    return this.courses.listCourses(teacherId);
  }

  listGrades(teacherId: string, country?: string): Promise<GradeItem[]> {
    return this.courses.listGrades(teacherId, country);
  }

  createCourse(
    teacherId: string,
    dto: Parameters<TeacherCoursesService['createCourse']>[1],
  ) {
    return this.courses.createCourse(teacherId, dto);
  }

  updateCourse(
    user: TeacherActor,
    courseId: string,
    dto: Parameters<TeacherCoursesService['updateCourse']>[2],
  ) {
    return this.courses.updateCourse(user, courseId, dto);
  }

  addModule(user: TeacherActor, courseId: string, title: string) {
    return this.courses.addModule(user, courseId, title);
  }

  reorderModules(user: TeacherActor, courseId: string, moduleIds: string[]) {
    return this.courses.reorderModules(user, courseId, moduleIds);
  }

  updateModule(user: TeacherActor, moduleId: string, dto: { title: string }) {
    return this.courses.updateModule(user, moduleId, dto);
  }

  addLesson(
    user: TeacherActor,
    moduleId: string,
    dto: { title: string; content?: string },
  ) {
    return this.courses.addLesson(user, moduleId, dto);
  }

  updateLesson(
    user: TeacherActor,
    lessonId: string,
    dto: Partial<{ title: string; content: string }>,
  ) {
    return this.courses.updateLesson(user, lessonId, dto);
  }

  reorderModuleItems(
    user: TeacherActor,
    moduleId: string,
    items: Array<{ id: string; type: 'lesson' | 'quiz' }>,
  ) {
    return this.courses.reorderModuleItems(user, moduleId, items);
  }

  getCourseCurriculumFor(user: TeacherActor, courseId: string) {
    return this.courses.getCourseCurriculumFor(user, courseId);
  }

  getCourseCurriculum(courseId: string) {
    return this.courses.getCourseCurriculum(courseId);
  }

  deleteLesson(user: TeacherActor, lessonId: string) {
    return this.courses.deleteLesson(user, lessonId);
  }

  deleteModule(user: TeacherActor, moduleId: string) {
    return this.courses.deleteModule(user, moduleId);
  }

  upsertQuiz(user: TeacherActor, lessonId: string, payload: QuizPayload) {
    return this.assessments.upsertQuiz(user, lessonId, payload);
  }

  upsertModuleQuiz(user: TeacherActor, moduleId: string, payload: QuizPayload) {
    return this.assessments.upsertModuleQuiz(user, moduleId, payload);
  }

  upsertCourseQuiz(user: TeacherActor, courseId: string, payload: QuizPayload) {
    return this.assessments.upsertCourseQuiz(user, courseId, payload);
  }

  createQuiz(
    user: TeacherActor,
    courseId: string,
    dto: QuizPayload & { targetType: 'course' | 'module' | 'lesson'; targetId: string },
  ) {
    return this.assessments.createQuiz(user, courseId, dto);
  }

  updateQuiz(user: TeacherActor, quizId: string, payload: QuizPayload) {
    return this.assessments.updateQuiz(user, quizId, payload);
  }

  deleteQuiz(user: TeacherActor, quizId: string) {
    return this.assessments.deleteQuiz(user, quizId);
  }

  moveQuiz(user: TeacherActor, quizId: string, direction: 'up' | 'down') {
    return this.assessments.moveQuiz(user, quizId, direction);
  }

  quizSubmissions(
    user: TeacherActor,
    groupId: string,
    quizId: string,
    studentId?: string,
  ) {
    return this.assessments.quizSubmissions(user, groupId, quizId, studentId);
  }

  gradeQuizAttempt(
    user: TeacherActor,
    attemptId: string,
    grades: Record<string, number>,
  ) {
    return this.assessments.gradeQuizAttempt(user, attemptId, grades);
  }

  createHomework(user: TeacherActor, lessonId: string, dto: CreateHomeworkDto) {
    return this.assessments.createHomework(user, lessonId, dto);
  }

  getLessonHomework(user: TeacherActor, lessonId: string, groupId?: string) {
    return this.assessments.getLessonHomework(user, lessonId, groupId);
  }

  updateHomework(user: TeacherActor, homeworkId: string, dto: UpdateHomeworkDto) {
    return this.assessments.updateHomework(user, homeworkId, dto);
  }

  deleteHomework(user: TeacherActor, homeworkId: string) {
    return this.assessments.deleteHomework(user, homeworkId);
  }

  setGroupHomeworkAccess(
    user: TeacherActor,
    groupId: string,
    homeworkId: string,
    dto: SetGroupHomeworkAccessDto,
  ) {
    return this.assessments.setGroupHomeworkAccess(user, groupId, homeworkId, dto);
  }

  getHomeworkSubmissions(
    user: TeacherActor,
    groupId: string,
    homeworkId: string,
  ): Promise<HomeworkRosterSummaryDto> {
    return this.assessments.getHomeworkSubmissions(user, groupId, homeworkId);
  }

  gradeHomeworkSubmission(
    user: TeacherActor,
    groupId: string,
    homeworkId: string,
    studentId: string,
    dto: GradeHomeworkSubmissionDto,
  ): Promise<HomeworkSubmissionDto> {
    return this.assessments.gradeHomeworkSubmission(
      user,
      groupId,
      homeworkId,
      studentId,
      dto,
    );
  }

  entryCodes(user: TeacherActor, groupId: string) {
    return this.groups.entryCodes(user, groupId);
  }

  createEntryCode(user: TeacherActor, groupId: string, maxUses: number) {
    return this.groups.createEntryCode(user, groupId, maxUses);
  }

  addGroup(
    user: TeacherActor,
    courseId: string,
    dto: Parameters<TeacherGroupsService['addGroup']>[2],
  ) {
    return this.groups.addGroup(user, courseId, dto);
  }

  updateGroup(
    user: TeacherActor,
    groupId: string,
    dto: Parameters<TeacherGroupsService['updateGroup']>[2],
  ) {
    return this.groups.updateGroup(user, groupId, dto);
  }

  groupPacing(user: TeacherActor, groupId: string) {
    return this.groups.groupPacing(user, groupId);
  }

  setLessonAccess(
    user: TeacherActor,
    groupId: string,
    lessonId: string,
    dto: { isUnlocked?: boolean; isHidden?: boolean },
  ) {
    return this.groups.setLessonAccess(user, groupId, lessonId, dto);
  }

  setQuizVisibility(
    user: TeacherActor,
    groupId: string,
    quizId: string,
    isHidden: boolean,
  ) {
    return this.groups.setQuizVisibility(user, groupId, quizId, isHidden);
  }

  groupRoster(user: TeacherActor, groupId: string) {
    return this.groups.groupRoster(user, groupId);
  }

  announce(user: TeacherActor, groupId: string, message: string) {
    return this.groups.announce(user, groupId, message);
  }

  searchStudents(phone: string) {
    return this.groups.searchStudents(phone);
  }

  bulkAddStudents(
    user: TeacherActor,
    groupId: string,
    students: Array<{ name: string; phoneNumber: string }>,
  ) {
    return this.groups.bulkAddStudents(user, groupId, students);
  }

  moveStudent(
    user: TeacherActor,
    studentId: string,
    fromGroupId: string,
    toGroupId: string,
  ) {
    return this.groups.moveStudent(user, studentId, fromGroupId, toGroupId);
  }

  removeStudent(user: TeacherActor, groupId: string, studentId: string) {
    return this.groups.removeStudent(user, groupId, studentId);
  }

  getAttendance(user: TeacherActor, groupId: string, lessonId: string) {
    return this.gradebookService.getAttendance(user, groupId, lessonId);
  }

  setAttendance(
    user: TeacherActor,
    groupId: string,
    lessonId: string,
    records: Array<{ studentId: string; isPresent: boolean }>,
  ) {
    return this.gradebookService.setAttendance(user, groupId, lessonId, records);
  }

  groupStats(user: TeacherActor, groupId: string) {
    return this.gradebookService.groupStats(user, groupId);
  }

  gradebook(user: TeacherActor, groupId: string) {
    return this.gradebookService.gradebook(user, groupId);
  }

  getGradebookOverview(user: TeacherActor, groupId: string) {
    return this.gradebookService.getGradebookOverview(user, groupId);
  }

  addGradeColumn(
    user: TeacherActor,
    groupId: string,
    dto: { title: string; maxScore?: number },
  ) {
    return this.gradebookService.addGradeColumn(user, groupId, dto);
  }

  deleteGradeColumn(user: TeacherActor, groupId: string, columnId: string) {
    return this.gradebookService.deleteGradeColumn(user, groupId, columnId);
  }

  setGradeCell(
    user: TeacherActor,
    groupId: string,
    columnId: string,
    studentId: string,
    score: number | null,
    teacherNote?: string,
  ) {
    return this.gradebookService.setGradeCell(
      user,
      groupId,
      columnId,
      studentId,
      score,
      teacherNote,
    );
  }
}

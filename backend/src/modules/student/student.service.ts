import { Injectable } from '@nestjs/common';
import type {
  HomeworkSubmissionDto,
  StudentHomeworkDto,
  SubmitHomeworkDto,
} from '../../../shared/api';
import { StudentDashboardService } from './student-dashboard.service';
import { StudentCurriculumService } from './student-curriculum.service';
import { StudentAssessmentsService } from './student-assessments.service';

/** Facade composing student dashboard, curriculum, and assessments services. */
@Injectable()
export class StudentService {
  constructor(
    private readonly dashboard: StudentDashboardService,
    private readonly curriculumService: StudentCurriculumService,
    private readonly assessments: StudentAssessmentsService,
  ) {}

  myGroups(studentId: string) {
    return this.dashboard.myGroups(studentId);
  }

  myGroupsForStudents(studentIds: string[]) {
    return this.dashboard.myGroupsForStudents(studentIds);
  }

  batchGradeTotals(studentIds: string[], groupIds: string[]) {
    return this.dashboard.batchGradeTotals(studentIds, groupIds);
  }

  home(studentId: string) {
    return this.dashboard.home(studentId);
  }

  joinByCode(studentId: string, joinCode: string, entryCode?: string) {
    return this.dashboard.joinByCode(studentId, joinCode, entryCode);
  }

  curriculum(studentId: string, groupId: string) {
    return this.curriculumService.curriculum(studentId, groupId);
  }

  markComplete(studentId: string, lessonId: string, groupId?: string) {
    return this.curriculumService.markComplete(studentId, lessonId, groupId);
  }

  unmarkComplete(studentId: string, lessonId: string, groupId?: string) {
    return this.curriculumService.unmarkComplete(studentId, lessonId, groupId);
  }

  getLesson(studentId: string, lessonId: string, groupId?: string) {
    return this.curriculumService.getLesson(studentId, lessonId, groupId);
  }

  getLessonHomework(
    studentId: string,
    groupId: string,
    lessonId: string,
  ): Promise<StudentHomeworkDto[]> {
    return this.assessments.getLessonHomework(studentId, groupId, lessonId);
  }

  submitHomework(
    studentId: string,
    groupId: string,
    homeworkId: string,
    dto: SubmitHomeworkDto,
  ): Promise<HomeworkSubmissionDto> {
    return this.assessments.submitHomework(studentId, groupId, homeworkId, dto);
  }

  getQuizByLesson(studentId: string, lessonId: string, groupId?: string) {
    return this.assessments.getQuizByLesson(studentId, lessonId, groupId);
  }

  getQuiz(studentId: string, quizId: string, groupId?: string) {
    return this.assessments.getQuiz(studentId, quizId, groupId);
  }

  startQuiz(studentId: string, quizId: string, groupId: string) {
    return this.assessments.startQuiz(studentId, quizId, groupId);
  }

  submitQuiz(
    studentId: string,
    quizId: string,
    groupId: string,
    answers: Record<string, string>,
    sessionId?: string,
  ) {
    return this.assessments.submitQuiz(studentId, quizId, groupId, answers, sessionId);
  }

  getGroupQuiz(studentId: string, groupId: string, quizId: string) {
    return this.assessments.getGroupQuiz(studentId, groupId, quizId);
  }

  myGrades(studentId: string, groupId: string) {
    return this.assessments.myGrades(studentId, groupId);
  }

  getGradebook(studentId: string, groupId: string) {
    return this.assessments.getGradebook(studentId, groupId);
  }
}

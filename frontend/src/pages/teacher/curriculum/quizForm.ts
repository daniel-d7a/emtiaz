import type { QuestionBankItemDto } from '../../../lib/api';
import type { TeacherQuizQuestion as QuizQuestionData } from '../../../../../shared/api';

export type QuestionForm = {
  questionType: 'MCQ' | 'TRUE_FALSE' | 'WRITTEN';
  prompt: string;
  imageKey: string | null;
  imageUrl: string | null;
  options: string[];
  correctIndex: number | null;
  correctBool: 'true' | 'false' | '';
  modelAnswer: string;
  explanation?: string | null;
  points?: number;
  bankItemId?: string | null;
};

export const blankQuestion = (): QuestionForm => ({
  questionType: 'MCQ',
  prompt: '',
  imageKey: null,
  imageUrl: null,
  options: ['', ''],
  correctIndex: null,
  correctBool: '',
  modelAnswer: '',
  explanation: null,
  points: 1,
  bankItemId: null,
});

export const isBlankQuestion = (q: QuestionForm): boolean =>
  !q.prompt.trim() &&
  !q.imageKey &&
  q.options.every((o) => !o.trim()) &&
  q.correctIndex === null &&
  !q.correctBool &&
  !q.modelAnswer.trim();

export const bankItemToQuestionForm = (item: QuestionBankItemDto): QuestionForm => ({
  questionType: item.questionType,
  prompt: item.prompt,
  imageKey: item.imageKey ?? null,
  imageUrl: item.imageUrl ?? null,
  options: item.options?.length ? item.options : ['', ''],
  correctIndex:
    item.questionType === 'MCQ' && item.options
      ? item.options.findIndex((o) => o === item.correctAnswer)
      : null,
  correctBool:
    item.questionType === 'TRUE_FALSE'
      ? item.correctAnswer.toLowerCase() === 'false'
        ? 'false'
        : 'true'
      : '',
  modelAnswer: item.questionType === 'WRITTEN' ? item.correctAnswer : '',
  explanation: item.explanation,
  points: item.points,
  bankItemId: item.id,
});

export const formQuestion = (q: QuizQuestionData): QuestionForm => ({
  questionType: q.questionType,
  prompt: q.prompt,
  imageKey: q.imageKey,
  imageUrl: q.imageUrl,
  options: q.options?.length ? q.options : ['', ''],
  correctIndex:
    q.questionType === 'MCQ' && q.options
      ? q.options.findIndex((option) => option === q.correctAnswer)
      : null,
  correctBool:
    q.questionType === 'TRUE_FALSE'
      ? q.correctAnswer.toLowerCase() === 'false'
        ? 'false'
        : 'true'
      : '',
  modelAnswer: q.questionType === 'WRITTEN' ? q.correctAnswer : '',
  explanation: q.explanation ?? null,
  points: q.points,
  bankItemId: q.bankItemId ?? null,
});

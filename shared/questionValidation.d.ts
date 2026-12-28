export const QUESTION_LIMITS: Readonly<{
  questionText: number;
  correctAnswer: number;
  options: number;
  optionText: number;
  fields: number;
  fieldLabel: number;
  acceptedAnswers: number;
  acceptedAnswerText: number;
  explanation: number;
  points: number;
}>;
export type QuestionField =
  | 'question_text'
  | 'answer_format'
  | 'options'
  | 'field_labels'
  | 'accepted_answers'
  | 'correct_answer'
  | 'auto_check'
  | 'is_bonus'
  | 'points'
  | 'explanation'
  | 'media_id'
  | 'answer_media_id';
export type QuestionFieldErrors = Partial<Record<QuestionField, string>>;
export interface QuestionValidationInput {
  question_text: unknown;
  correct_answer: unknown;
  answer_format: unknown;
  options: unknown;
  field_labels: unknown;
  accepted_answers: unknown;
  points: unknown;
  auto_check: unknown;
  is_bonus: unknown;
  explanation: unknown;
  media_id?: unknown;
  answer_media_id?: unknown;
}
export function isQuestionField(value: string): value is QuestionField;
export function readQuestionFieldErrors(value: unknown): QuestionFieldErrors;
export function parseQuestionLines(value: string): string[];
export function validateQuestion(input: QuestionValidationInput): QuestionFieldErrors;

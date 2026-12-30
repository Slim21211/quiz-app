import type { Question, MediaAsset } from '@/types';
export type { MediaAsset } from '@/types';

export interface QuizRound {
  id: string;
  quiz_id: string;
  name: string;
  instructions: string;
  order_number: number;
  duration_seconds: number;
  stake_mode: 'none' | 'bonus' | 'points';
}
export type RoundQuestion = Pick<
  Question,
  | 'id'
  | 'question_text'
  | 'order_number'
  | 'answer_format'
  | 'options'
  | 'field_labels'
  | 'points'
  | 'is_bonus'
  | 'media_id'
> & { media?: MediaAsset; locked?: boolean };
export type AnswerDraft = Record<string, { text: string; stake: number }>;
export interface RoundState {
  server_time: string;
  completed: boolean;
  round: QuizRound | null;
  review_round?: QuizRound | null;
  attempt: { id: string; deadline: string; draft: AnswerDraft; revision: number } | null;
  questions: RoundQuestion[];
}
export interface DraftReceipt {
  server_time: string;
  saved: { id: string; deadline: string; revision: number };
}

export interface RoundCommand {
  quiz_id: string;
  visit_id: string;
  operation: 'enter' | 'start' | 'save' | 'submit' | 'exit' | 'state' | 'acknowledge';
  round_id?: string;
  answers?: AnswerDraft;
  revision?: number;
  media_prepared?: boolean;
}
export type QuestionInput = Omit<Question, 'id' | 'order_number'>;

export interface RoundMediaManifest {
  round_id: string;
  media: (MediaAsset & { size_bytes?: number })[];
}

export interface MediaAsset {
  id: string;
  url: string;
  content_type: string;
}

export interface Quiz {
  id: string;
  name: string;
  slug: string;
  is_active: boolean;
  created_at: string;
  question_count: number;
  round_count?: number;
  duration_seconds?: number;
  participant_count?: number;
  can_reset_test_attempt?: boolean;
}

export interface Question {
  id: string;
  quiz_id: string;
  question_text: string;
  correct_answer: string;
  order_number: number;
  round_id: string;
  answer_format: 'text' | 'letter' | 'parts' | 'matching';
  options: string[];
  field_labels: string[];
  accepted_answers: string[];
  auto_check: boolean;
  points: number;
  is_bonus: boolean;
  media_id: string | null;
  answer_media_id: string | null;
  explanation: string;
}

export interface ReviewedAnswer {
  id: string;
  answer_text: string;
  is_correct: boolean | null;
  points_awarded: number | null;
  stake: number;
  question: Pick<
    Question,
    | 'id'
    | 'quiz_id'
    | 'question_text'
    | 'correct_answer'
    | 'explanation'
    | 'order_number'
    | 'answer_media_id'
  >;
}

export interface ParticipantWithAnswers {
  id: string;
  participant_number: string | null;
  answers: ReviewedAnswer[];
}

export interface ParticipantResult {
  score?: number;
  id: string;
  name: string;
  correct_count: number;
  answered_count: number;
  pending_count: number;
  total_count: number;
}

export interface QuizResults {
  ranked: ParticipantResult[];
  pending: { id: string; name: string; checked_count: number; total_count: number }[];
  playing: { id: string; name: string; answered_count: number; total_count: number }[];
}

export interface QuizProgress {
  finished_rounds?: number;
  score?: number;
  quiz_id: string;
  correct_count: number | null;
  answered_count: number;
  pending_count: number;
  total_count: number;
  completed: boolean;
}

export interface PersonalAnswer {
  check_method?: 'exact' | 'normalized' | 'typo' | 'manual' | 'empty' | 'unmatched' | null;
  appeal?: AnswerAppeal | null;
  points_awarded?: number;
  id: string;
  answer_text: string;
  is_correct: boolean;
  question: Pick<
    Question,
    'id' | 'question_text' | 'correct_answer' | 'order_number' | 'explanation'
  > & { options?: string[]; media?: MediaAsset; answer_media?: MediaAsset };
}

export type ReviewSummary =
  | { status: 'not_started' | 'in_progress' | 'pending' }
  | { status: 'ready'; score?: number; correct_count: number; total_count: number };

export type PersonalReview =
  | { status: 'not_started' | 'in_progress' | 'pending' }
  | {
      status: 'ready';
      score?: number;
      correct_count: number;
      total_count: number;
      answers: PersonalAnswer[];
    };

export interface UserSession {
  admin: boolean;
  user: {
    id: string;
    vk_id: number;
    display_name: string;
    avatar?: string;
    is_admin: boolean;
  } | null;
}

export interface AnswerAppeal {
  id: string;
  status: 'pending' | 'accepted' | 'rejected';
  reason: string;
  decision_note: string;
}
export interface PendingAppeal extends AnswerAppeal {
  created_at: string;
  answer: {
    id: string;
    answer_text: string;
    is_correct: boolean;
    participant: { participant_number: string | null };
    question: { question_text: string; correct_answer: string; quiz_id: string };
  };
}
export interface ResultSummary {
  score: number;
  correct_count: number;
  total_count: number;
}
export type RoundResult =
  | { status: 'not_started' | 'in_progress' | 'pending' }
  | {
      status: 'ready';
      round: { id: string; name: string; order_number: number };
      summary: ResultSummary;
      overall: ResultSummary;
      answers: PersonalAnswer[];
    };

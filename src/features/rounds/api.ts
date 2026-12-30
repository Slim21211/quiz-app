import type {
  QuizRound,
  DraftReceipt,
  RoundState,
  RoundCommand,
  MediaAsset,
  QuestionInput,
  RoundMediaManifest,
} from './types';
import { api } from '@/app/api';

export const roundsApi = api.injectEndpoints({
  endpoints: (builder) => ({
    rounds: builder.query<QuizRound[], string>({
      query: (quizId) => `?action=rounds&quizId=${encodeURIComponent(quizId)}`,
      providesTags: ['Round'],
    }),
    saveRound: builder.mutation<void, Omit<QuizRound, 'id'> & { id?: string }>({
      query: (body) => ({ url: '?action=round', method: body.id ? 'PATCH' : 'POST', body }),
      invalidatesTags: ['Round', 'Quiz'],
    }),
    deleteRound: builder.mutation<void, string>({
      query: (id) => ({ url: '?action=round', method: 'DELETE', body: { id } }),
      invalidatesTags: ['Round', 'Quiz'],
    }),
    prepareRoundMedia: builder.mutation<
      RoundMediaManifest,
      { quiz_id: string; round_id: string; visit_id: string }
    >({
      query: (body) => ({ url: '?action=round-media', method: 'POST', body, timeout: 20000 }),
    }),
    roundTurn: builder.mutation<RoundState | DraftReceipt, RoundCommand>({
      query: (body) => ({
        url: '?action=round-play',
        method: 'POST',
        body: body.operation === 'save' ? { ...body, compact_save: true } : body,
        keepalive: body.operation === 'exit',
        timeout: 15000,
      }),
      invalidatesTags: (_result, error, body) => {
        if (error || ['save', 'state', 'start', 'acknowledge'].includes(body.operation)) return [];
        return body.operation === 'enter' ? ['Progress'] : ['Progress', 'Answer', 'ReviewCount'];
      },
    }),
    resetOwnTest: builder.mutation<{ reset_count: number }, string>({
      query: (quiz_id) => ({ url: '?action=quiz-test-reset', method: 'POST', body: { quiz_id } }),
      invalidatesTags: ['Quiz', 'Question', 'Progress', 'Answer', 'ReviewCount'],
    }),
    saveRoundQuestion: builder.mutation<void, QuestionInput & { id?: string }>({
      query: (body) => ({ url: '?action=question', method: body.id ? 'PATCH' : 'POST', body }),
      invalidatesTags: ['Question', 'Quiz'],
    }),
    uploadMedia: builder.mutation<
      { id: string; url: string },
      { quiz_id: string; content_type: string; size_bytes: number }
    >({ query: (body) => ({ url: '?action=media-upload', method: 'POST', body }) }),
    confirmMedia: builder.mutation<MediaAsset, string>({
      query: (id) => ({ url: '?action=media-confirm', method: 'POST', body: { id } }),
    }),
    previewMedia: builder.query<MediaAsset, string>({
      query: (id) => `?action=media-preview&id=${encodeURIComponent(id)}`,
    }),
  }),
});
export const {
  useRoundsQuery,
  useSaveRoundMutation,
  useDeleteRoundMutation,
  useRoundTurnMutation,
  usePrepareRoundMediaMutation,
  useResetOwnTestMutation,
  useSaveRoundQuestionMutation,
  useUploadMediaMutation,
  useConfirmMediaMutation,
  usePreviewMediaQuery,
} = roundsApi;

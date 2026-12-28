import type { BaseQueryFn, FetchArgs, FetchBaseQueryError } from '@reduxjs/toolkit/query/react';
import type {
  RoundResult,
  AnswerAppeal,
  PendingAppeal,
  Quiz,
  Question,
  ParticipantWithAnswers,
  QuizResults,
  QuizProgress,
  PersonalReview,
  UserSession,
} from '@/types';
import { getApiBaseUrl } from '@/lib/apiUrl';
import { createApiSessions } from '@/lib/apiSession';
import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react';

const endpoint = getApiBaseUrl(import.meta.env.VITE_API_BASE_URL);
const sessions = createApiSessions(endpoint);
const transportQuery = fetchBaseQuery({
  baseUrl: endpoint,
  credentials: 'omit',
  prepareHeaders: (headers) => {
    sessions.prepare(headers);
    return headers;
  },
});
const baseQuery: BaseQueryFn<string | FetchArgs, unknown, FetchBaseQueryError> = async (
  argumentsValue,
  context,
  extraOptions,
) => {
  const result = await transportQuery(argumentsValue, context, extraOptions);
  if (result.meta?.response) sessions.capture(result.meta.response.headers);
  return result;
};

export const api = createApi({
  reducerPath: 'api',
  baseQuery,
  tagTypes: ['Quiz', 'Question', 'Answer', 'Session', 'Progress', 'ReviewCount'],
  endpoints: (builder) => ({
    getSession: builder.query<UserSession, void>({
      query: () => '?action=session',
      providesTags: ['Session'],
    }),
    login: builder.mutation<UserSession, string>({
      query: (access_token) => ({
        url: '?action=vk-login',
        method: 'POST',
        body: { access_token },
      }),
      invalidatesTags: ['Session', 'Quiz', 'Progress'],
      async onQueryStarted(_argument, { dispatch, queryFulfilled }) {
        try {
          await queryFulfilled;
          dispatch(api.util.resetApiState());
        } catch {
          /* Login error is shown by the form. */
        }
      },
    }),
    logout: builder.mutation<void, void>({
      query: () => ({ url: '?action=logout', method: 'POST' }),
      invalidatesTags: ['Session'],
      async onQueryStarted(_argument, { dispatch, queryFulfilled }) {
        try {
          await queryFulfilled;
          dispatch(api.util.resetApiState());
        } catch {
          /* Keep the session when logout fails. */
        }
      },
    }),
    getQuizzes: builder.query<Quiz[], void>({
      query: () => '?action=quizzes',
      providesTags: ['Quiz', 'Session'],
    }),
    getMyProgress: builder.query<QuizProgress[], void>({
      query: () => '?action=my-progress',
      providesTags: ['Progress'],
    }),
    getMyReview: builder.query<PersonalReview, string>({
      query: (quizId) => `?action=my-review&quizId=${encodeURIComponent(quizId)}`,
      providesTags: ['Answer', 'Progress'],
    }),
    getRoundResult: builder.query<RoundResult, { quizId: string; roundId: string }>({
      query: ({ quizId, roundId }) =>
        `?action=round-result&quizId=${encodeURIComponent(quizId)}&roundId=${encodeURIComponent(roundId)}`,
      providesTags: ['Answer', 'Progress'],
    }),
    submitAppeal: builder.mutation<AnswerAppeal, { answer_id: string; reason: string }>({
      query: (body) => ({ url: '?action=answer-appeal', method: 'POST', body }),
      invalidatesTags: ['Answer', 'ReviewCount'],
    }),
    getAppeals: builder.query<PendingAppeal[], string>({
      query: (quizId) => `?action=appeals&quizId=${encodeURIComponent(quizId)}`,
      providesTags: ['Answer', 'ReviewCount'],
    }),
    resolveAppeal: builder.mutation<void, { id: string; accept: boolean; note: string }>({
      query: (body) => ({ url: '?action=resolve-appeal', method: 'POST', body }),
      invalidatesTags: ['Answer', 'Progress', 'ReviewCount'],
    }),
    getReviewCount: builder.query<{ count: number }, void>({
      query: () => '?action=review-count',
      providesTags: ['ReviewCount', 'Session'],
    }),
    createQuiz: builder.mutation<Quiz, { name: string; slug: string }>({
      query: (body) => ({ url: '?action=quiz', method: 'POST', body }),
      invalidatesTags: ['Quiz'],
    }),
    updateQuiz: builder.mutation<
      void,
      { id: string; is_active: boolean } | { id: string; name: string }
    >({
      query: (body) => ({ url: '?action=quiz', method: 'PATCH', body }),
      invalidatesTags: ['Quiz'],
    }),
    getQuestions: builder.query<Question[], string>({
      query: (quizId) => `?action=questions&quizId=${encodeURIComponent(quizId)}`,
      providesTags: ['Question'],
    }),
    deleteQuestion: builder.mutation<void, string>({
      query: (id) => ({ url: '?action=question', method: 'DELETE', body: { id } }),
      invalidatesTags: ['Question', 'Quiz'],
    }),
    getParticipantsWithAnswers: builder.query<ParticipantWithAnswers[], string>({
      query: (quizId) => `?action=review&quizId=${encodeURIComponent(quizId)}`,
      providesTags: ['Answer'],
    }),
    checkAnswer: builder.mutation<void, { id: string; is_correct: boolean | null }>({
      query: (body) => ({ url: '?action=review', method: 'PATCH', body }),
      invalidatesTags: ['Answer', 'Progress', 'ReviewCount'],
    }),
    getResults: builder.query<QuizResults, string>({
      query: (quizId) => `?action=results&quizId=${encodeURIComponent(quizId)}`,
      providesTags: ['Answer'],
    }),
  }),
});

export const {
  useGetSessionQuery,
  useLoginMutation,
  useLogoutMutation,
  useGetQuizzesQuery,
  useGetMyProgressQuery,
  useGetMyReviewQuery,
  useGetRoundResultQuery,
  useSubmitAppealMutation,
  useGetAppealsQuery,
  useResolveAppealMutation,
  useGetReviewCountQuery,
  useCreateQuizMutation,
  useUpdateQuizMutation,
  useGetQuestionsQuery,
  useDeleteQuestionMutation,
  useGetParticipantsWithAnswersQuery,
  useCheckAnswerMutation,
  useGetResultsQuery,
} = api;

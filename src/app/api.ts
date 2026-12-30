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
  ReviewSummary,
  UserSession,
} from '@/types';
import { finishRoundBeforeLogout } from '@/features/rounds/roundExit';
import { getApiBaseUrl } from '@/lib/apiUrl';
import { createApiSessions } from '@/lib/apiSession';
import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react';

const endpoint = getApiBaseUrl(import.meta.env.VITE_API_BASE_URL);
export const sessions = createApiSessions(endpoint);
const transportQuery = fetchBaseQuery({
  baseUrl: endpoint,
  credentials: 'omit',
  timeout: 25000,
  redirect: 'error',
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
  const operation = context.endpoint;
  if (operation === 'getSession' && !sessions.hasToken)
    return { data: { admin: false, user: null } };
  const isPublic = ['getSession', 'getQuizzes', 'login'].includes(operation);
  const unauthorized = { error: { status: 401, data: null } };
  if (!isPublic && !sessions.authenticated) return unauthorized;
  const version = sessions.version;
  const result = await transportQuery(argumentsValue, context, extraOptions);
  // A response from a previous identity must never update the current session.
  if (sessions.sync()) context.dispatch(api.util.resetApiState());
  if (version !== sessions.version) return unauthorized;
  if (result.error) {
    if (result.error.status === 403 && !isPublic) {
      void context.dispatch(
        api.endpoints.getSession.initiate(undefined, { subscribe: false, forceRefetch: true }),
      );
    }
    if (result.error.status === 401 && !isPublic) {
      sessions.clear();
      context.dispatch(api.util.resetApiState());
    }
    return result;
  }
  if (operation === 'login' || operation === 'getSession') {
    const profile = result.data;
    const invalid = { error: { status: 502, data: null } };
    if (
      !profile ||
      typeof profile !== 'object' ||
      !('user' in profile) ||
      !('admin' in profile) ||
      typeof profile.admin !== 'boolean'
    )
      return invalid;
    if (
      profile.user !== null &&
      (typeof profile.user !== 'object' ||
        !('display_name' in profile.user) ||
        typeof profile.user.display_name !== 'string' ||
        !('is_admin' in profile.user) ||
        profile.admin !== profile.user.is_admin)
    )
      return invalid;
    if (operation === 'login') {
      const headers = result.meta?.response?.headers;
      if (!profile.user || !headers?.get('X-Quiz-Player-Session')) return invalid;
      sessions.capture(headers);
    }
    const previouslyAuthenticated = sessions.authenticated;
    if (!sessions.verify(!!profile.user)) return invalid;
    if (!profile.user && previouslyAuthenticated) context.dispatch(api.util.resetApiState());
  }
  if (operation === 'logout') sessions.clear();
  return result;
};

export const api = createApi({
  reducerPath: 'api',
  baseQuery,
  tagTypes: ['Quiz', 'Round', 'Question', 'Answer', 'Progress', 'ReviewCount'],
  endpoints: (builder) => ({
    getSession: builder.query<UserSession, void>({
      query: () => '?action=session',
    }),
    login: builder.mutation<UserSession, string>({
      query: (access_token) => ({
        url: '?action=vk-login',
        method: 'POST',
        body: { access_token },
      }),
      async onQueryStarted(_argument, { dispatch, queryFulfilled }) {
        try {
          const { data } = await queryFulfilled;
          dispatch(api.util.resetApiState());
          dispatch(
            api.util.upsertQueryEntries([
              { endpointName: 'getSession', arg: undefined, value: data },
            ]),
          );
        } catch {
          /* Login error is shown by the form. */
        }
      },
    }),
    logout: builder.mutation<void, void>({
      async queryFn(_argument, _context, _options, send) {
        const version = sessions.version;
        await finishRoundBeforeLogout();
        if (version !== sessions.version) return { error: { status: 401, data: null } };
        const result = await send({ url: '?action=logout', method: 'POST' });
        return result.error ? { error: result.error } : { data: undefined };
      },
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
      providesTags: ['Quiz'],
    }),
    getMyProgress: builder.query<QuizProgress[], void>({
      query: () => '?action=my-progress',
      providesTags: ['Progress'],
    }),
    getReviewSummary: builder.query<ReviewSummary, string>({
      query: (quizId) => `?action=my-review&quizId=${encodeURIComponent(quizId)}&summary=1`,
      providesTags: ['Answer', 'Progress'],
    }),
    getMyReview: builder.query<PersonalReview, string>({
      keepUnusedDataFor: 0,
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
      providesTags: ['ReviewCount'],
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
  useGetReviewSummaryQuery,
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

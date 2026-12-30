import { reviewRoutes, signReviewMedia } from '../server/reviews.js';
import { resolveUser, loginVk, sessionProfile } from '../server/vk-auth.js';
import { roundRoutes, questionFields } from '../server/rounds.js';
import { resetOwnQuizAttempt } from '../server/quiz-admin.js';
import { MAX_JSON_BYTES } from '../server/limits.js';
import { handleCors } from '../server/cors.js';
import { createHmac } from 'node:crypto';
import { Buffer } from 'node:buffer';
import process from 'node:process';
import { groupResults, summarizeAnswers } from '../server/results.js';
import { createClient } from '@supabase/supabase-js';
import {
  HttpError,
  sessionSecret,
  requireSameOrigin,
  requireChangedRow,
  textField,
  uuidField,
} from '../server/security.js';

function database() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new HttpError(503, 'Сервис временно недоступен. Попробуйте позже.');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

function checked(result) {
  if (result.error) {
    if (result.error.code === '23505')
      throw new HttpError(409, 'Такая ссылка или номер вопроса уже занят. Обновите страницу.');
    if (result.error.code === 'P0001') {
      if (['Invalid media', 'Invalid answer media'].includes(result.error.message)) {
        const field =
          result.error.message === 'Invalid answer media' ? 'answer_media_id' : 'media_id';
        const message = 'Файл не готов или относится к другому квизу. Загрузите медиа заново.';
        throw new HttpError(400, message, { [field]: message });
      }
      const messages = {
        'Add questions before publishing':
          'Добавьте хотя бы один вопрос в каждый раунд перед публикацией.',
        'Quiz is not active': 'Квиз скрыт организатором.',
        'Hide quiz before editing': 'Скройте квиз перед изменением содержания.',
        'Content is locked':
          'В квизе уже есть участники. Для новых вопросов создайте отдельный квиз.',
        'Round belongs to another visit':
          'Раунд уже открыт в другом окне или завершён. Откройте квиз заново.',
        'Invalid next round': 'Этот раунд уже завершён или пока недоступен.',
        'Empty round': 'В раунде пока нет вопросов.',
        'Invalid round review': 'Этот разбор уже просмотрен или недоступен. Обновите страницу.',
        'Round review pending': 'Дождитесь проверки ответов этого раунда.',
        'Review round before continuing':
          'Посмотрите результаты предыдущего раунда перед продолжением.',
        'Invalid appeal reason': 'Укажите причину обращения: до 1000 символов.',
        'Answer is not available': 'Этот ответ недоступен для обращения.',
        'Answer cannot be appealed': 'Оспорить можно только неправильный проверенный ответ.',
        'Appeal is already resolved': 'Решение по обращению уже принято. Обновите список.',
        'Admin required': 'Доступ только для организатора.',
        'Invalid appeal decision': 'Проверьте решение и комментарий.',
        'Invalid draft': 'Бланк слишком большой или имеет неверный формат.',
        'Invalid answer': 'Проверьте ответы: одна строка до 2000 символов, ставка 0, 1 или 2.',
      };
      const message = Object.hasOwn(messages, result.error.message)
        ? messages[result.error.message]
        : 'Не удалось изменить квиз. Обновите страницу и проверьте настройки.';
      throw new HttpError(409, message);
    }
    throw new HttpError(503, 'Не удалось получить или сохранить данные. Повторите попытку позже.');
  }
  return result.data;
}

async function readRows(query) {
  const rows = [];
  const pageSize = 500;
  let offset = 0;
  while (true) {
    const page = checked(await query.range(offset, offset + pageSize - 1)) || [];
    rows.push(...page);
    if (page.length < pageSize) return rows;
    offset += pageSize;
  }
}

async function rateLimit(supabase, request, response, category, limit, windowSeconds, playerId) {
  // Vercel overwrites x-forwarded-for at its edge. Local requests use the socket.
  const address =
    request.runtime === 'supabase'
      ? playerId === undefined
        ? 'shared'
        : `player:${playerId}`
      : process.env.VERCEL === '1'
        ? String(request.headers['x-forwarded-for'] || '')
            .split(',')[0]
            .trim()
        : request.socket?.remoteAddress || 'local';
  const fingerprint = createHmac('sha256', sessionSecret())
    .update(`${category}:${address}`)
    .digest('hex');
  const allowed = checked(
    await supabase.rpc('consume_rate_limit', {
      p_key: fingerprint,
      p_limit: limit,
      p_window: windowSeconds,
    }),
  );
  if (!allowed) {
    response.setHeader('Retry-After', String(windowSeconds));
    throw new HttpError(429, 'Слишком много запросов. Повторите попытку позже.');
  }
}

const methods = {
  session: ['GET'],
  'vk-login': ['POST'],
  rounds: ['GET'],
  round: ['POST', 'PATCH', 'DELETE'],
  'round-play': ['POST'],
  'round-media': ['POST'],
  'media-upload': ['POST'],
  'media-confirm': ['POST'],
  'media-preview': ['GET'],
  logout: ['POST'],
  quizzes: ['GET'],
  'my-progress': ['GET'],
  'my-review': ['GET'],
  'round-result': ['GET'],
  'answer-appeal': ['POST'],
  appeals: ['GET'],
  'resolve-appeal': ['POST'],
  'review-count': ['GET'],
  quiz: ['POST', 'PATCH'],
  'quiz-test-reset': ['POST'],
  questions: ['GET'],
  question: ['POST', 'PATCH', 'DELETE'],
  review: ['GET', 'PATCH'],
  results: ['GET'],
};

export default async function handler(request, response) {
  const started = performance.now();
  const action = request.query.action;
  const diagnostic = {
    action: typeof action === 'string' && Object.hasOwn(methods, action) ? action : 'unknown',
    stage: 'request',
    status: 200,
  };
  response.setHeader('Cache-Control', 'no-store');
  response.setHeader('X-Content-Type-Options', 'nosniff');
  try {
    if (handleCors(request, response)) return;
    if (typeof action !== 'string' || !Object.hasOwn(methods, action))
      throw new HttpError(404, 'Маршрут не найден.');
    if (!methods[action].includes(request.method)) {
      response.setHeader('Allow', methods[action].join(', '));
      throw new HttpError(405, 'Метод не поддерживается.');
    }
    if (request.method !== 'GET') requireSameOrigin(request);
    const body = request.body || {};
    if (typeof body !== 'object' || Array.isArray(body))
      throw new HttpError(400, 'Некорректный запрос.');
    if (Buffer.byteLength(JSON.stringify(body)) > MAX_JSON_BYTES)
      throw new HttpError(413, 'Слишком большой запрос.');
    const supabase = database();
    if (action === 'vk-login') {
      diagnostic.stage = 'login_limit';
      await rateLimit(supabase, request, response, 'vk-login', 100, 60);
      return response.json(await loginVk(request, response, supabase, checked, diagnostic));
    }
    diagnostic.stage = 'session';
    const user = await resolveUser(request, supabase, checked, diagnostic);
    diagnostic.stage = 'handle';
    const admin = user?.is_admin === true;
    if (action === 'session') return response.json({ admin, user: sessionProfile(user) });
    if (action === 'logout') {
      if (user) checked(await supabase.from('app_sessions').delete().eq('id', user.session_id));
      response.setHeader('X-Quiz-Player-Session', '');
      return response.json({ success: true });
    }
    if (!user && action !== 'quizzes')
      throw new HttpError(401, 'Войдите через ВК, чтобы продолжить.');
    if (
      [
        'rounds',
        'round',
        'round-play',
        'round-media',
        'media-upload',
        'media-confirm',
        'media-preview',
      ].includes(action)
    ) {
      await rateLimit(supabase, request, response, 'round', 300, 60, user?.id);
      return await roundRoutes(action, request, response, supabase, checked, user);
    }
    if (
      ['quiz', 'quiz-test-reset', 'questions', 'question', 'review', 'review-count'].includes(
        action,
      ) &&
      !admin
    )
      throw new HttpError(403, 'Доступ только для организатора.');
    if (['round-result', 'answer-appeal', 'appeals', 'resolve-appeal'].includes(action)) {
      await rateLimit(
        supabase,
        request,
        response,
        action === 'answer-appeal' ? 'appeal' : 'results',
        action === 'answer-appeal' ? 10 : 300,
        60,
        user?.id,
      );
      return await reviewRoutes(action, request, response, supabase, checked, user, readRows);
    }
    if (action === 'quiz-test-reset') {
      await rateLimit(supabase, request, response, 'test-reset', 10, 60, user.id);
      return response.json(
        await resetOwnQuizAttempt(supabase, checked, uuidField(body.quiz_id), user.id),
      );
    }
    if (action === 'review-count') {
      const [result, appeals] = await Promise.all([
        supabase
          .from('answers')
          .select('id', { count: 'exact', head: true })
          .is('is_correct', null),
        supabase
          .from('answer_appeals')
          .select('id', { count: 'exact', head: true })
          .eq('status', 'pending'),
      ]);
      checked(result);
      checked(appeals);
      return response.json({ count: (result.count || 0) + (appeals.count || 0) });
    }
    if (action === 'my-review') {
      if (request.query.summary === '1') {
        const [progress] = checked(
          await supabase.rpc('player_progress', {
            p_user_id: user.id,
            p_quiz_id: uuidField(request.query.quizId),
          }),
        );
        if (!progress) return response.json({ status: 'not_started' });
        if (!progress.completed) return response.json({ status: 'in_progress' });
        if (progress.pending_count) return response.json({ status: 'pending' });
        const { score, correct_count, total_count } = progress;
        return response.json({ status: 'ready', score, correct_count, total_count });
      }
      // Read eligibility and answer details in one database snapshot.
      const participant = checked(
        await supabase
          .from('participants')
          .select(
            'answers(id, answer_text, is_correct, points_awarded, stake, check_method, appeal:answer_appeals(id,status,reason,decision_note), question:questions(id, question_text, correct_answer, explanation, order_number, options, media_id, answer_media_id)), quiz:quizzes!inner(is_active, questions(count))',
          )
          .eq('quiz_id', uuidField(request.query.quizId))
          .eq('user_id', user.id)
          .eq('quiz.is_active', true)
          .maybeSingle(),
      );
      if (!participant) return response.json({ status: 'not_started' });
      const summary = summarizeAnswers(
        participant.answers,
        participant.quiz.questions[0]?.count || 0,
      );
      if (!summary.completed) return response.json({ status: 'in_progress' });
      if (summary.pending_count > 0) return response.json({ status: 'pending' });
      await signReviewMedia(supabase, checked, participant.answers);
      return response.json({
        status: 'ready',
        correct_count: summary.correct_count,
        score: summary.score,
        total_count: summary.total_count,
        answers: participant.answers
          .map(
            ({ id, answer_text, is_correct, points_awarded, check_method, appeal, question }) => ({
              id,
              answer_text,
              points_awarded,
              check_method,
              appeal,
              is_correct,
              question,
            }),
          )
          .sort((left, right) => left.question.order_number - right.question.order_number),
      });
    }
    if (action === 'quizzes') {
      let query = supabase
        .from('quizzes')
        .select(
          `id,name,slug,is_active,created_at,questions(count),quiz_rounds(duration_seconds)${admin ? ',participants(count)' : ''}`,
        )
        .order('created_at', { ascending: false })
        .order('id');
      if (!admin) query = query.eq('is_active', true);
      const [quizzes, attempts] = await Promise.all([
        readRows(query),
        admin
          ? readRows(
              supabase.from('participants').select('quiz_id').eq('user_id', user.id).order('id'),
            )
          : [],
      ]);
      const ownQuizIds = new Set(attempts.map((participant) => participant.quiz_id));
      return response.json(
        quizzes.map(({ questions, participants, quiz_rounds = [], ...quiz }) => ({
          round_count: quiz_rounds.length,
          duration_seconds: quiz_rounds.reduce((sum, round) => sum + round.duration_seconds, 0),
          ...quiz,
          question_count: questions[0]?.count || 0,
          ...(admin
            ? {
                participant_count: participants?.[0]?.count || 0,
                can_reset_test_attempt: participants?.[0]?.count === 1 && ownQuizIds.has(quiz.id),
              }
            : {}),
        })),
      );
    }
    if (action === 'quiz') {
      if (request.method === 'PATCH') {
        const fields = {};
        if (body.is_active !== undefined) {
          if (typeof body.is_active !== 'boolean')
            throw new HttpError(400, 'Некорректный статус квиза.');
          fields.is_active = body.is_active;
        }
        if (body.name !== undefined) fields.name = textField(body.name, 'Название', 120);
        if (Object.keys(fields).length === 0)
          throw new HttpError(400, 'Укажите название или статус квиза.');
        const updated = checked(
          await supabase
            .from('quizzes')
            .update(fields)
            .eq('id', uuidField(body.id))
            .select('id')
            .maybeSingle(),
        );
        if (!updated) throw new HttpError(404, 'Квиз не найден.');
        return response.json({ success: true });
      }
      const name = textField(body.name, 'Название', 120);
      const slug = textField(body.slug, 'Ссылка', 80);
      if (
        !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) ||
        ['main', 'new', 'admin', 'results'].includes(slug)
      )
        throw new HttpError(
          400,
          'Используйте латинские буквы, цифры и дефис. Ссылка зарезервирована или некорректна.',
        );
      const quiz = checked(await supabase.rpc('create_round_quiz', { p_name: name, p_slug: slug }));
      diagnostic.status = 201;
      return response.status(201).json({ ...quiz, question_count: 0 });
    }
    if (action === 'questions') {
      return response.json(
        await readRows(
          supabase
            .from('questions')
            .select('*')
            .eq('quiz_id', uuidField(request.query.quizId))
            .order('order_number'),
        ),
      );
    }
    if (action === 'question') {
      if (request.method === 'DELETE') {
        await requireChangedRow(
          supabase.from('questions').delete().eq('id', uuidField(body.id)),
          checked,
        );
      } else {
        const fields = questionFields(body);
        if (request.method === 'PATCH') {
          await requireChangedRow(
            supabase.from('questions').update(fields).eq('id', uuidField(body.id)),
            checked,
          );
        } else {
          const quizId = uuidField(body.quiz_id);
          const latest = checked(
            await supabase
              .from('questions')
              .select('order_number')
              .eq('quiz_id', quizId)
              .order('order_number', { ascending: false })
              .limit(1),
          );
          checked(
            await supabase.from('questions').insert({
              ...fields,
              quiz_id: quizId,
              order_number: (latest[0]?.order_number || 0) + 1,
            }),
          );
        }
      }
      return response.json({ success: true });
    }
    if (action === 'review') {
      if (request.method === 'PATCH') {
        if (body.is_correct !== null && typeof body.is_correct !== 'boolean')
          throw new HttpError(400, 'Некорректная оценка.');
        await requireChangedRow(
          supabase
            .from('answers')
            .update({
              is_correct: body.is_correct,
              check_method: body.is_correct === null ? null : 'manual',
            })
            .eq('id', uuidField(body.id)),
          checked,
        );
        return response.json({ success: true });
      }
      const participants = await readRows(
        supabase
          .from('participants')
          .select(
            'id, participant_number, answers(id, answer_text, is_correct, points_awarded, stake, question:questions(id, quiz_id, question_text, correct_answer, explanation, order_number, answer_media_id))',
          )
          .eq('quiz_id', uuidField(request.query.quizId))
          .order('created_at')
          .order('id'),
      );
      participants.forEach((participant) =>
        participant.answers.sort(
          (left, right) => left.question.order_number - right.question.order_number,
        ),
      );
      return response.json(participants);
    }
    if (action === 'results') {
      const quizId = uuidField(request.query.quizId);
      const standings = checked(
        await supabase.rpc('quiz_standings', { p_quiz_id: quizId, p_admin: admin }),
      );
      if (!standings) throw new HttpError(404, 'Квиз недоступен.');
      return response.json(groupResults(standings.participants, standings.total_count));
    }
    if (action === 'my-progress') {
      return response.json(checked(await supabase.rpc('player_progress', { p_user_id: user.id })));
    }
    throw new HttpError(404, 'Маршрут не найден.');
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500;
    // Never log request bodies, database errors or credentials.
    diagnostic.status = status;
    const userFacing = error instanceof HttpError && [400, 404, 409, 413].includes(status);
    return response.status(status).json({
      ...(userFacing ? { kind: 'quiz' } : {}),
      message: status >= 500 ? 'Сервис временно недоступен. Попробуйте позже.' : error.message,
      ...(error instanceof HttpError && error.fieldErrors
        ? { field_errors: error.fieldErrors }
        : {}),
    });
  } finally {
    const durationMs = Math.round(performance.now() - started);
    if (request.runtime === 'supabase' || process.env.QUIZ_DIAGNOSTICS === 'true') {
      const record = JSON.stringify({ event: 'quiz_request', ...diagnostic, durationMs });
      if (diagnostic.status >= 400) console.warn(record);
      else console.info(record);
    }
  }
}

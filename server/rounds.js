import { randomUUID } from 'node:crypto';
import { HttpError, requireChangedRow, textField, uuidField } from './security.js';
import { validateQuestion } from '../shared/questionValidation.js';

const mimeTypes = new Map([
  ['image/jpeg', 'jpg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
  ['audio/mpeg', 'mp3'],
  ['audio/mp4', 'm4a'],
  ['audio/ogg', 'ogg'],
  ['video/mp4', 'mp4'],
  ['video/webm', 'webm'],
]);

export function integerField(value, minimum, maximum) {
  if (!Number.isInteger(value) || value < minimum || value > maximum)
    throw new HttpError(400, 'Проверьте числовые настройки.');
  return value;
}

export function questionFields(body) {
  const errors = validateQuestion({ ...body, explanation: body.explanation ?? '' });
  if (Object.keys(errors).length) throw new HttpError(400, Object.values(errors).join(' '), errors);
  return {
    round_id: uuidField(body.round_id),
    question_text: textField(body.question_text, 'Вопрос', 4000),
    correct_answer: textField(body.correct_answer, 'Правильный ответ', 1000),
    answer_format: body.answer_format,
    options: body.options.map((value) => value.trim()),
    field_labels: body.field_labels.map((value) => value.trim()),
    accepted_answers: body.accepted_answers.map((value) => value.trim()),
    auto_check: body.auto_check,
    points: integerField(body.points, 1, 10),
    is_bonus: body.is_bonus,
    media_id: body.media_id ? uuidField(body.media_id) : null,
    ...(Object.hasOwn(body, 'answer_media_id')
      ? { answer_media_id: body.answer_media_id ? uuidField(body.answer_media_id) : null }
      : {}),
    explanation: (body.explanation || '').trim(),
  };
}

function normalizeRoundState(state) {
  // PostgreSQL may serialize an absent composite row as an object of null fields.
  return {
    ...state,
    round: state.round?.id ? state.round : null,
    review_round: state.review_round?.id ? state.review_round : null,
  };
}

export async function roundRoutes(action, request, response, database, checked, user) {
  if (action === 'round-play') {
    if (!user) throw new HttpError(401, 'Войдите через ВК, чтобы участвовать.');
    const body = request.body;
    if (
      !['enter', 'start', 'save', 'submit', 'exit', 'state', 'acknowledge'].includes(body.operation)
    )
      throw new HttpError(400, 'Неизвестное действие раунда.');
    if (
      body.answers !== undefined &&
      (!body.answers ||
        typeof body.answers !== 'object' ||
        Array.isArray(body.answers) ||
        Object.entries(body.answers).some(([questionId, answer]) => {
          uuidField(questionId);
          return (
            !answer ||
            typeof answer !== 'object' ||
            Array.isArray(answer) ||
            typeof answer.text !== 'string' ||
            answer.text.length > 2000 ||
            /[\r\n\u2028\u2029]/.test(answer.text) ||
            ![0, 1, 2].includes(answer.stake)
          );
        }))
    )
      throw new HttpError(400, 'Проверьте ответы и ставки в бланке.');
    const state = normalizeRoundState(
      checked(
        await database.rpc('round_turn', {
          p_user_id: user.id,
          p_quiz_id: uuidField(body.quiz_id),
          p_visit_id: uuidField(body.visit_id),
          p_action: body.operation,
          p_round_id: body.round_id ? uuidField(body.round_id) : null,
          p_answers: body.answers || {},
          p_revision: integerField(body.revision ?? 0, 0, 2147483647),
          p_name: user.display_name,
        }),
      ),
    );
    // Older clients still expect a full state. Transitions always return the full state.
    if (body.operation === 'save' && body.compact_save === true && state.attempt?.id) {
      const { id, deadline, revision } = state.attempt;
      return response.json({ saved: { id, deadline, revision }, server_time: state.server_time });
    }
    const media =
      body.operation === 'save' || (body.operation === 'start' && body.media_prepared === true)
        ? []
        : await signMediaCollection(
            database,
            checked,
            (state.questions || []).flatMap((question) =>
              question.media_id ? [question.media_id] : [],
            ),
          );
    const byId = new Map(media.map((asset) => [asset.id, asset]));
    for (const [index, question] of (state.questions || []).entries()) {
      question.order_number = index + 1;
      if (byId.has(question.media_id)) question.media = byId.get(question.media_id);
    }
    return response.json(state);
  }
  if (action === 'round-media') {
    if (!user) throw new HttpError(401, 'Войдите через ВК, чтобы участвовать.');
    const body = request.body;
    const state = normalizeRoundState(
      checked(
        await database.rpc('round_turn', {
          p_user_id: user.id,
          p_quiz_id: uuidField(body.quiz_id),
          p_visit_id: uuidField(body.visit_id),
          p_action: 'state',
        }),
      ),
    );
    const roundId = uuidField(body.round_id);
    if (state.completed || state.review_round || !state.round || state.round.id !== roundId)
      throw new HttpError(409, 'Раунд изменился. Откройте квиз заново.');
    const questions = checked(
      await database
        .from('questions')
        .select('media_id')
        .eq('round_id', roundId)
        .not('media_id', 'is', null),
    );
    return response.json({
      round_id: roundId,
      media: await signMediaCollection(
        database,
        checked,
        questions.map((question) => question.media_id),
      ),
    });
  }
  if (!user?.is_admin) throw new HttpError(403, 'Доступ только для организатора.');
  const body = request.body || {};
  if (action === 'rounds') {
    return response.json(
      checked(
        await database
          .from('quiz_rounds')
          .select('*')
          .eq('quiz_id', uuidField(request.query.quizId))
          .order('order_number'),
      ),
    );
  }
  if (action === 'round') {
    if (request.method === 'DELETE') {
      const roundId = uuidField(body.id);
      const count = checked(
        await database.from('questions').select('id').eq('round_id', roundId).limit(1),
      );
      if (count.length) throw new HttpError(409, 'Сначала удалите вопросы этого раунда.');
      await requireChangedRow(database.from('quiz_rounds').delete().eq('id', roundId), checked);
    } else {
      if (!['none', 'bonus', 'points'].includes(body.stake_mode))
        throw new HttpError(400, 'Проверьте режим ставок.');
      const fields = {
        name: textField(body.name, 'Название раунда', 120),
        instructions: typeof body.instructions === 'string' ? body.instructions.slice(0, 4000) : '',
        duration_seconds: integerField(body.duration_seconds, 15, 3600),
        order_number: integerField(body.order_number, 1, 1000),
        stake_mode: body.stake_mode,
      };
      if (request.method === 'PATCH')
        await requireChangedRow(
          database.from('quiz_rounds').update(fields).eq('id', uuidField(body.id)),
          checked,
        );
      else
        checked(
          await database
            .from('quiz_rounds')
            .insert({ ...fields, quiz_id: uuidField(body.quiz_id) }),
        );
    }
    return response.json({ success: true });
  }
  if (action === 'media-upload') {
    const quizId = uuidField(body.quiz_id);
    if (!mimeTypes.has(body.content_type))
      throw new HttpError(400, 'Допустимы JPG, PNG, WebP, MP3, M4A, OGG, MP4 и WebM.');
    const size = integerField(body.size_bytes, 1, 52428800);
    const participants = checked(
      await database.from('participants').select('id').eq('quiz_id', quizId).limit(1),
    );
    if (participants.length) throw new HttpError(409, 'В квизе уже есть участники.');
    const objectPath = `${quizId}/${randomUUID()}.${mimeTypes.get(body.content_type)}`;
    const asset = checked(
      await database
        .from('media_assets')
        .insert({
          quiz_id: quizId,
          object_path: objectPath,
          content_type: body.content_type,
          size_bytes: size,
        })
        .select('id')
        .single(),
    );
    const upload = checked(
      await database.storage.from('quiz-media').createSignedUploadUrl(objectPath),
    );
    return response.json({ id: asset.id, url: upload.signedUrl });
  }
  if (action === 'media-confirm') {
    const asset = checked(
      await database.from('media_assets').select('*').eq('id', uuidField(body.id)).single(),
    );
    const info = checked(await database.storage.from('quiz-media').info(asset.object_path));
    if (info.size !== asset.size_bytes || info.contentType !== asset.content_type)
      throw new HttpError(400, 'Размер или тип загруженного файла не совпадает.');
    checked(await database.from('media_assets').update({ ready: true }).eq('id', asset.id));
    return response.json(await signMedia(database, checked, asset.id));
  }
  if (action === 'media-preview')
    return response.json(await signMedia(database, checked, uuidField(request.query.id)));
  throw new HttpError(404, 'Маршрут не найден.');
}

// Cache only signatures, after the caller has checked access and loaded ready assets.
// Keep at least 30 minutes of the two-hour lifetime for playback and retries.
const signatures = new Map();
const signedLifetime = 7200;
function cachedUrl(path) {
  const cached = signatures.get(path);
  if (cached && cached.until > Date.now()) return cached.url;
  signatures.delete(path);
  return null;
}
function rememberUrl(path, url) {
  if (signatures.size >= 512) signatures.delete(signatures.keys().next().value);
  signatures.set(path, { url, until: Date.now() + (signedLifetime - 1800) * 1000 });
  return url;
}

export async function signMedia(database, checked, identifier) {
  const asset = checked(
    await database
      .from('media_assets')
      .select('id,object_path,content_type')
      .eq('id', identifier)
      .eq('ready', true)
      .single(),
  );
  let url = cachedUrl(asset.object_path);
  if (!url) {
    const signed = checked(
      await database.storage.from('quiz-media').createSignedUrl(asset.object_path, signedLifetime),
    );
    url = rememberUrl(asset.object_path, signed.signedUrl);
  }
  return { id: asset.id, url, content_type: asset.content_type };
}

export async function signMediaCollection(database, checked, identifiers) {
  const unique = [...new Set(identifiers)];
  if (!unique.length) return [];
  const assets = checked(
    await database
      .from('media_assets')
      .select('id,object_path,content_type,size_bytes')
      .in('id', unique)
      .eq('ready', true),
  );
  if (assets.length !== unique.length)
    throw new HttpError(503, 'Не все файлы раунда готовы. Повторите загрузку.');
  const byPath = new Map(assets.map((asset) => [asset.object_path, cachedUrl(asset.object_path)]));
  const missing = [...byPath.keys()].filter((path) => !byPath.get(path));
  if (missing.length) {
    const signed = checked(
      await database.storage.from('quiz-media').createSignedUrls(missing, signedLifetime),
    );
    for (const item of signed) {
      if (item.signedUrl && !item.error && byPath.has(item.path))
        byPath.set(item.path, rememberUrl(item.path, item.signedUrl));
    }
  }
  return assets.map((asset) => {
    const url = byPath.get(asset.object_path);
    if (!url) throw new HttpError(503, 'Не удалось подготовить файлы раунда. Повторите загрузку.');
    return {
      id: asset.id,
      url,
      content_type: asset.content_type,
      size_bytes: asset.size_bytes,
    };
  });
}

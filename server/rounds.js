import { randomUUID } from 'node:crypto';
import { HttpError, textField, uuidField } from './security.js';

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

function stringList(value, maximum, itemLength) {
  if (
    !Array.isArray(value) ||
    value.length > maximum ||
    value.some((entry) => typeof entry !== 'string' || entry.length > itemLength)
  )
    throw new HttpError(400, 'Проверьте варианты и поля ответа.');
  return value.map((entry) => entry.trim());
}

export function questionFields(body) {
  if (!['text', 'letter', 'parts', 'matching'].includes(body.answer_format))
    throw new HttpError(400, 'Неизвестный формат ответа.');
  if (typeof body.auto_check !== 'boolean' || typeof body.is_bonus !== 'boolean')
    throw new HttpError(400, 'Проверьте настройки вопроса.');
  const options = stringList(body.options, 12, 500);
  const fieldLabels = stringList(body.field_labels, 8, 120);
  if (body.answer_format === 'letter' && options.length < 2)
    throw new HttpError(400, 'Добавьте минимум два варианта.');
  if (body.answer_format === 'parts' && fieldLabels.length < 2)
    throw new HttpError(400, 'Добавьте минимум два поля.');
  return {
    round_id: uuidField(body.round_id),
    question_text: textField(body.question_text, 'Вопрос', 4000),
    correct_answer: textField(body.correct_answer, 'Правильный ответ', 1000),
    answer_format: body.answer_format,
    options,
    field_labels: fieldLabels,
    accepted_answers: stringList(body.accepted_answers, 20, 1000),
    auto_check: body.auto_check,
    points: integerField(body.points, 1, 10),
    is_bonus: body.is_bonus,
    media_id: body.media_id ? uuidField(body.media_id) : null,
    explanation:
      typeof body.explanation === 'string' && body.explanation.length <= 4000
        ? body.explanation.trim()
        : '',
  };
}

export async function roundRoutes(action, request, response, database, checked, user) {
  if (action === 'round-play') {
    if (!user) throw new HttpError(401, 'Войдите через ВК, чтобы участвовать.');
    const body = request.body;
    if (!['enter', 'start', 'save', 'submit', 'exit', 'state'].includes(body.operation))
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
    const state = checked(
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
    );
    for (const [index, question] of (state.questions || []).entries()) {
      question.order_number = index + 1;
      if (question.media_id && body.operation !== 'save')
        question.media = await signMedia(database, checked, question.media_id);
    }
    return response.json(state);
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
      checked(await database.from('quiz_rounds').delete().eq('id', roundId));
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
        checked(await database.from('quiz_rounds').update(fields).eq('id', uuidField(body.id)));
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

export async function signMedia(database, checked, identifier) {
  const asset = checked(
    await database
      .from('media_assets')
      .select('id,object_path,content_type')
      .eq('id', identifier)
      .eq('ready', true)
      .single(),
  );
  const signed = checked(
    await database.storage.from('quiz-media').createSignedUrl(asset.object_path, 7200),
  );
  return { id: asset.id, url: signed.signedUrl, content_type: asset.content_type };
}

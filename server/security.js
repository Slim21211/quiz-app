import { createHmac, timingSafeEqual } from 'node:crypto';
import { Buffer } from 'node:buffer';
import process from 'node:process';

export class HttpError extends Error {
  constructor(status, message, fieldErrors) {
    super(message);
    this.status = status;
    if (fieldErrors) this.fieldErrors = fieldErrors;
  }
}

export function equalSecrets(actual, expected) {
  const actualHash = createHmac('sha256', 'comparison').update(actual).digest();
  const expectedHash = createHmac('sha256', 'comparison').update(expected).digest();
  return timingSafeEqual(actualHash, expectedHash);
}

export function sessionSecret() {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new HttpError(503, 'Серверные сессии не настроены.');
  return secret;
}

export function signSession(payload, secret = sessionSecret()) {
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const signature = createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${signature}`;
}

export function readSession(value, secret = sessionSecret(), now = Date.now()) {
  if (typeof value !== 'string') return null;
  const [encoded, signature, ...extra] = value.split('.');
  if (!encoded || !signature || extra.length) return null;
  const expected = createHmac('sha256', secret).update(encoded).digest('base64url');
  if (!equalSecrets(signature, expected)) return null;
  try {
    const payload = JSON.parse(Buffer.from(encoded, 'base64url').toString());
    return Number.isFinite(payload.expires) && payload.expires > now ? payload : null;
  } catch {
    return null;
  }
}

export function isAllowedOrigin(origin, environment = process.env) {
  if (typeof origin !== 'string' || origin === 'null') return false;
  const configured = [
    environment.WEB_APP_URL,
    ...(environment.ADDITIONAL_WEB_APP_ORIGINS || '').split(','),
  ];
  return configured.some((value) => {
    if (!value?.trim()) return false;
    try {
      return origin === new URL(value.trim()).origin;
    } catch {
      return false;
    }
  });
}

export function requireSameOrigin(request) {
  const origin = request.headers.origin;
  if (!origin) throw new HttpError(403, 'Отсутствует Origin запроса.');
  if (!isAllowedOrigin(origin)) throw new HttpError(403, 'Недопустимый источник запроса.');
}

export function textField(value, label, maxLength) {
  if (typeof value !== 'string' || !value.trim() || value.trim().length > maxLength) {
    throw new HttpError(400, `Проверьте поле «${label}» (до ${maxLength} символов).`);
  }
  return value.trim();
}

export function uuidField(value) {
  if (
    typeof value !== 'string' ||
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
  ) {
    throw new HttpError(400, 'Не удалось найти выбранные данные. Обновите страницу.');
  }
  return value;
}

export async function requireChangedRow(query, checked) {
  const changed = checked(await query.select('id'));
  if (changed?.length !== 1)
    throw new HttpError(409, 'Запись больше недоступна. Обновите страницу и проверьте изменения.');
}

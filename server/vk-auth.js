import process from 'node:process';
import { HttpError, readSession, signSession, textField } from './security.js';

function vkAvatar(value) {
  if (typeof value !== 'string' || value.length > 1024) return undefined;
  try {
    const url = new URL(value);
    if (
      url.protocol === 'https:' &&
      !url.username &&
      !url.password &&
      /(^|\.)(vkuserphoto\.ru|userapi\.com|vk\.com|vk\.ru|vk-cdn\.net)$/.test(url.hostname)
    )
      return url.href;
  } catch {
    // A missing or malformed avatar should never block login.
  }
}

export function sessionProfile(user) {
  if (!user) return null;
  const { id, vk_id, display_name, is_admin, avatar } = user;
  return { id, vk_id, display_name, is_admin, ...(avatar ? { avatar } : {}) };
}

export async function resolveUser(request, database, checked, diagnostic) {
  const token = request.headers['x-quiz-player-session'];
  if (!token) {
    diagnostic.session = 'absent';
    return null;
  }
  const payload = readSession(token);
  if (payload?.provider !== 'vk' || typeof payload.session_id !== 'string') {
    diagnostic.session = 'invalid_or_expired';
    return null;
  }
  const session = checked(
    await database
      .from('app_sessions')
      .select('id, expires_at, user:app_users(id,vk_id,display_name,is_admin)')
      .eq('id', payload.session_id)
      .maybeSingle(),
  );
  if (!session?.user?.id || !(Date.parse(session.expires_at) > Date.now())) {
    diagnostic.session = session?.user?.id ? 'expired' : 'revoked';
    return null;
  }
  return { ...session.user, avatar: vkAvatar(payload.avatar), session_id: session.id };
}

export async function loginVk(request, response, database, checked, diagnostic) {
  diagnostic.stage = 'login_input';
  const accessToken = textField(request.body?.access_token, 'Вход через ВК', 4096);
  const appId = process.env.VK_APP_ID;
  if (!appId || !/^\d+$/.test(appId)) throw new HttpError(503, 'Вход через ВК не настроен.');
  let profile;
  diagnostic.stage = 'vk_network';
  try {
    const result = await fetch(
      `https://id.vk.ru/oauth2/user_info?client_id=${encodeURIComponent(appId)}`,
      {
        method: 'POST',
        body: new URLSearchParams({ access_token: accessToken }),
        signal: AbortSignal.timeout(10000),
      },
    );
    if (!result.ok) {
      diagnostic.stage = 'vk_http';
      diagnostic.upstreamStatus = result.status;
      throw new Error('VK unavailable');
    }
    diagnostic.stage = 'vk_profile';
    const payload = await result.json();
    profile = payload.user;
    if (
      !profile ||
      !Number.isSafeInteger(Number(profile.user_id)) ||
      Number(profile.user_id) <= 0 ||
      typeof profile.first_name !== 'string'
    )
      throw new Error('Invalid VK profile');
  } catch (error) {
    if (error?.name === 'TimeoutError') diagnostic.stage = 'vk_timeout';
    if (
      diagnostic.stage === 'vk_network' ||
      diagnostic.stage === 'vk_timeout' ||
      diagnostic.upstreamStatus >= 500
    )
      throw new HttpError(503, 'Вход через ВК временно недоступен. Попробуйте позже.');
    throw new HttpError(401, 'Не удалось подтвердить вход через ВК. Попробуйте войти заново.');
  }
  diagnostic.stage = 'save_profile';
  const vkId = Number(profile.user_id);
  const displayName =
    `${profile.first_name} ${typeof profile.last_name === 'string' ? profile.last_name : ''}`
      .trim()
      .slice(0, 120);
  const user = checked(
    await database
      .from('app_users')
      .upsert({ vk_id: vkId, display_name: displayName }, { onConflict: 'vk_id' })
      .select('id,vk_id,display_name,is_admin')
      .single(),
  );
  // Only an explicit server allowlist may grant administration automatically.
  if (
    (process.env.VK_ADMIN_IDS || '').split(',').some((value) => value.trim() === String(vkId)) &&
    !user.is_admin
  ) {
    diagnostic.stage = 'assign_role';
    checked(await database.from('app_users').update({ is_admin: true }).eq('id', user.id));
    user.is_admin = true;
  }
  diagnostic.stage = 'create_session';
  const avatar = vkAvatar(profile.avatar);
  const expires = Date.now() + 8 * 3600000;
  const [created] = await Promise.all([
    database
      .from('app_sessions')
      .insert({ user_id: user.id, expires_at: new Date(expires).toISOString() })
      .select('id')
      .single(),
    // Expired sessions are rejected at read time. Cleanup must not invalidate a successful login.
    database.from('app_sessions').delete().lt('expires_at', new Date().toISOString()),
  ]);
  const session = checked(created);
  diagnostic.stage = 'sign_session';
  response.setHeader(
    'X-Quiz-Player-Session',
    signSession({ provider: 'vk', session_id: session.id, expires, avatar }),
  );
  return { admin: user.is_admin, user: sessionProfile({ ...user, avatar }) };
}

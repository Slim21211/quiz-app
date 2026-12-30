import * as VKID from '@vkid/sdk';

export function reportLoginFailure(
  stage: 'storage' | 'widget' | 'callback' | 'state' | 'exchange' | 'timeout' | 'session',
): void {
  // Never include SDK errors, callback URLs or credentials.
  console.warn('quiz_login', { stage });
}

interface LoginTransaction {
  state: string;
  verifier: string;
  created: number;
  returnTo: string;
}
const transactionPrefix = 'quizroom:vk:transaction:';
const transactionLifetime = 600000;
function transactionKey(state: string): string {
  return transactionPrefix + state;
}
function returnPath(path: string): string {
  if (
    !path.startsWith('/') ||
    path.startsWith('//') ||
    path.includes('\\') ||
    /[\t\r\n]/.test(path)
  )
    return '/';
  return path;
}
function clearExpiredTransactions(): void {
  for (const key of Object.keys(localStorage)) {
    if (!key.startsWith(transactionPrefix)) continue;
    try {
      const transaction: unknown = JSON.parse(localStorage.getItem(key) || 'null');
      if (
        transaction &&
        typeof transaction === 'object' &&
        'created' in transaction &&
        typeof transaction.created === 'number' &&
        Date.now() - transaction.created < transactionLifetime
      )
        continue;
    } catch {
      // Ignore incomplete login attempts.
    }
    localStorage.removeItem(key);
  }
}
const pending = new Map<string, Promise<string>>();
export const vkRedirectUrl =
  import.meta.env.VITE_VK_REDIRECT_URL || 'https://quiz.elvada.ru/auth/vk';
const appId = Number(import.meta.env.VITE_VK_APP_ID || '54995882');

function configure(transaction: LoginTransaction): void {
  VKID.Config.init({
    app: appId,
    redirectUrl: vkRedirectUrl,
    responseMode: VKID.ConfigResponseMode.Callback,
    source: VKID.ConfigSource.LOWCODE,
    scope: '',
    state: transaction.state,
    codeVerifier: transaction.verifier,
  });
}

export function beginLogin(returnTo: string): LoginTransaction {
  const bytes = crypto.getRandomValues(new Uint8Array(48));
  const verifier = btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=/g, '');
  const transaction = {
    state: crypto.randomUUID(),
    verifier,
    created: Date.now(),
    returnTo: returnPath(returnTo),
  };
  clearExpiredTransactions();
  localStorage.setItem(transactionKey(transaction.state), JSON.stringify(transaction));
  configure(transaction);
  return transaction;
}

function storedTransaction(state: string): LoginTransaction {
  const value: unknown = JSON.parse(localStorage.getItem(transactionKey(state)) || 'null');
  if (
    !value ||
    typeof value !== 'object' ||
    !('state' in value) ||
    value.state !== state ||
    !('verifier' in value) ||
    typeof value.verifier !== 'string' ||
    !('created' in value) ||
    typeof value.created !== 'number' ||
    Date.now() - value.created > transactionLifetime ||
    !('returnTo' in value) ||
    typeof value.returnTo !== 'string'
  )
    throw new Error('Вход устарел. Начните заново.');
  return {
    state,
    verifier: value.verifier,
    created: value.created,
    returnTo: returnPath(value.returnTo),
  };
}

export async function exchangeLogin(
  code: string,
  deviceId: string,
  state: string,
): Promise<string> {
  const transaction = storedTransaction(state);
  const existing = pending.get(state);
  if (existing) return existing;
  const exchange = (async () => {
    configure(transaction);
    let timeout: number | undefined;
    let timedOut = false;
    try {
      const tokens = await Promise.race([
        VKID.Auth.exchangeCode(code, deviceId, transaction.verifier),
        new Promise<never>((_resolve, reject) => {
          timeout = window.setTimeout(() => {
            timedOut = true;
            reject(new Error('VK login timed out'));
          }, 25000);
        }),
      ]);
      if (!tokens.access_token) throw new Error('Missing VK login response');
      return tokens.access_token;
    } catch (error) {
      reportLoginFailure(timedOut ? 'timeout' : 'exchange');
      throw error;
    } finally {
      window.clearTimeout(timeout);
    }
  })().finally(() => pending.delete(state));
  pending.set(state, exchange);
  return exchange;
}

export function completeLogin(state: string): string {
  const transaction = storedTransaction(state);
  localStorage.removeItem(transactionKey(state));
  return transaction.returnTo;
}

export function mountOneTap(
  container: HTMLElement,
  returnTo: string,
  onToken: (token: string, state: string) => Promise<void>,
  onError: () => void,
): () => void {
  const transaction = beginLogin(returnTo);
  let active = true;
  let exchanging = false;
  const widget = new VKID.OneTap();
  const fail = () => {
    if (!active) return;
    active = false;
    onError();
  };
  widget
    .render({ container, showAlternativeLogin: true })
    .on(VKID.WidgetEvents.ERROR, () => {
      if (!exchanging && active) {
        reportLoginFailure('widget');
        fail();
      }
    })
    .on(
      VKID.OneTapInternalEvents.LOGIN_SUCCESS,
      (payload: { code: string; device_id: string; state?: string }) => {
        if (!active || exchanging) return;
        if (
          !payload.code ||
          !payload.device_id ||
          (payload.state && payload.state !== transaction.state)
        ) {
          reportLoginFailure('state');
          fail();
          return;
        }
        exchanging = true;
        void exchangeLogin(payload.code, payload.device_id, transaction.state)
          .then((token) => (active ? onToken(token, transaction.state) : undefined))
          .catch(fail);
      },
    );
  return () => {
    active = false;
    void widget.close();
  };
}

export function callbackParameters(): {
  code: string;
  deviceId: string;
  state: string;
  returnTo: string;
} {
  const parameters = new URLSearchParams(location.search);
  const fragment = new URLSearchParams(location.hash.slice(1));
  for (const [key, value] of fragment) if (!parameters.has(key)) parameters.set(key, value);
  const encoded = parameters.get('payload');
  if (encoded) {
    const payload: unknown = JSON.parse(encoded);
    if (payload && typeof payload === 'object') {
      for (const [key, value] of Object.entries(payload))
        if (typeof value === 'string' && !parameters.has(key)) parameters.set(key, value);
    }
  }
  const code = parameters.get('code');
  const deviceId = parameters.get('device_id');
  const state = parameters.get('state');
  if (!code || !deviceId || !state) throw new Error('ВК не передал данные входа. Начните заново.');
  const { returnTo } = storedTransaction(state);
  return { code, deviceId, state, returnTo };
}

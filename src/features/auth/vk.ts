import * as VKID from '@vkid/sdk';

interface LoginTransaction {
  state: string;
  verifier: string;
  created: number;
  returnTo: string;
}
const transactionKey = 'quizroom:vk:transaction';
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
    returnTo:
      returnTo.startsWith('/') && !returnTo.startsWith('//') && !returnTo.includes('\\')
        ? returnTo
        : '/',
  };
  localStorage.setItem(transactionKey, JSON.stringify(transaction));
  configure(transaction);
  return transaction;
}

function storedTransaction(state: string): LoginTransaction {
  const value: unknown = JSON.parse(localStorage.getItem(transactionKey) || 'null');
  if (
    !value ||
    typeof value !== 'object' ||
    !('state' in value) ||
    value.state !== state ||
    !('verifier' in value) ||
    typeof value.verifier !== 'string' ||
    !('created' in value) ||
    typeof value.created !== 'number' ||
    Date.now() - value.created > 600000 ||
    !('returnTo' in value) ||
    typeof value.returnTo !== 'string'
  )
    throw new Error('Вход устарел. Начните заново.');
  return {
    state,
    verifier: value.verifier,
    created: value.created,
    returnTo:
      value.returnTo.startsWith('/') &&
      !value.returnTo.startsWith('//') &&
      !value.returnTo.includes('\\')
        ? value.returnTo
        : '/',
  };
}

export function exchangeLogin(code: string, deviceId: string, state: string): Promise<string> {
  const existing = pending.get(code);
  if (existing) return existing;
  const exchange = (async () => {
    const transaction = storedTransaction(state);
    configure(transaction);
    const tokens = await VKID.Auth.exchangeCode(code, deviceId, transaction.verifier);
    return tokens.access_token;
  })();
  pending.set(code, exchange);
  return exchange;
}

export function completeLogin(state: string): string {
  const transaction = storedTransaction(state);
  localStorage.removeItem(transactionKey);
  return transaction.returnTo;
}

export function mountOneTap(
  container: HTMLElement,
  returnTo: string,
  onToken: (token: string, state: string) => Promise<void>,
  onError: () => void,
): () => void {
  const transaction = beginLogin(returnTo);
  const widget = new VKID.OneTap();
  widget
    .render({ container, showAlternativeLogin: true })
    .on(VKID.WidgetEvents.ERROR, onError)
    .on(
      VKID.OneTapInternalEvents.LOGIN_SUCCESS,
      (payload: { code: string; device_id: string; state?: string }) => {
        if (payload.state && payload.state !== transaction.state) {
          onError();
          return;
        }
        void exchangeLogin(payload.code, payload.device_id, transaction.state)
          .then((token) => onToken(token, transaction.state))
          .catch(onError);
      },
    );
  return () => {
    void widget.close();
  };
}

export function callbackParameters(): { code: string; deviceId: string; state: string } {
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
  storedTransaction(state);
  return { code, deviceId, state };
}

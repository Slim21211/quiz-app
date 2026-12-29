interface SessionStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface ApiSessions {
  readonly version: number;
  readonly authenticated: boolean;
  readonly hasToken: boolean;
  prepare(headers: Headers): void;
  capture(headers: Headers): void;
  verify(signedIn: boolean): boolean;
  sync(): boolean;
  clear(): void;
}

function browserStorage(): SessionStorage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

export function createApiSessions(
  endpoint: string,
  storage: SessionStorage | null = browserStorage(),
): ApiSessions {
  const header = 'X-Quiz-Player-Session';
  const key = `${endpoint}:player`;
  let value = '';
  let version = 0;
  let authenticated = false;
  function sync(): boolean {
    if (!storage) return false;
    try {
      const current = storage.getItem(key) || '';
      if (current === value) return false;
      value = current;
      authenticated = false;
      version++;
      return true;
    } catch {
      return false;
    }
  }
  function save(token: string): void {
    value = token;
    authenticated = !!token;
    version++;
    try {
      if (value) storage?.setItem(key, value);
      else storage?.removeItem(key);
    } catch {
      // Continue with the in-memory session if browser storage is blocked.
      storage = null;
    }
  }
  sync();
  return {
    get version() {
      return version;
    },
    get authenticated() {
      return authenticated;
    },
    get hasToken() {
      return !!value;
    },
    sync,
    prepare(headers) {
      if (value) headers.set(header, value);
    },
    capture(headers) {
      if (headers.has(header)) save(headers.get(header) || '');
    },
    verify(signedIn) {
      if (!signedIn && value) {
        value = '';
        try {
          storage?.removeItem(key);
        } catch {
          storage = null;
        }
      }
      authenticated = signedIn && !!value;
      return signedIn === authenticated;
    },
    clear() {
      save('');
    },
  };
}

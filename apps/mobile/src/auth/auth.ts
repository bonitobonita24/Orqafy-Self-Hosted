// Auth flows for the mobile app (chunk 3b).
//
// `login` hits the chunk-3a bearer endpoint (POST {API_URL}/api/mobile/login),
// stores the returned token in SecureStore, and returns the safe user. All
// network/JSON handling is defensive: a 401 is a typed credential failure, any
// other fault collapses to a generic AuthError so callers never see a raw fetch
// rejection. NATIVE via token-store — typecheck-only here.
import { MOBILE_LOGIN_URL } from '@/config';

import { clearToken, getDeviceToken, saveDeviceToken, saveToken } from './token-store';

/** The safe, non-sensitive user identity carried by the session. */
export interface AuthUser {
  id: string;
  name: string;
  email: string;
}

/** Typed auth failure — distinguishes bad credentials from transport faults. */
export type AuthErrorKind = 'invalid' | 'rate_limited' | 'login_disabled' | 'failed';

export class AuthError extends Error {
  /** Machine-readable failure class (ORQ-75); `message` stays for older callers. */
  readonly kind: AuthErrorKind;
  /** Seconds from the `Retry-After` header on a 429, else null. */
  readonly retryAfterSec: number | null;

  constructor(
    message: string,
    opts: { kind?: AuthErrorKind; retryAfterSec?: number | null } = {},
  ) {
    super(message);
    this.name = 'AuthError';
    this.kind = opts.kind ?? (message === 'Invalid credentials' ? 'invalid' : 'failed');
    this.retryAfterSec = opts.retryAfterSec ?? null;
  }
}

/** Parse a `Retry-After` seconds header; anything non-positive/non-numeric is null. */
function parseRetryAfter(res: Response): number | null {
  const raw = res.headers?.get('retry-after') ?? null;
  if (raw === null || !/^\d{1,9}$/.test(raw.trim())) return null;
  const n = Number(raw.trim());
  return n > 0 ? n : null;
}

/** Build the typed error for a 429 (lock/rate limit vs password login disabled). */
async function rateLimitError(res: Response): Promise<AuthError> {
  const retryAfterSec = parseRetryAfter(res);
  let code: unknown;
  try {
    const body = (await res.json()) as { code?: unknown } | null;
    code = body?.code;
  } catch {
    code = undefined;
  }
  return new AuthError('Login failed', {
    kind: code === 'login_disabled' ? 'login_disabled' : 'rate_limited',
    retryAfterSec,
  });
}

/** Server response shape for a successful login (chunk 3a). */
interface LoginResponse {
  token: string;
  /** ORQ-74 trusted-device token (optional); skips the per-IP login lock only. */
  deviceToken?: unknown;
  user: AuthUser;
}

/** Upper bound on a storable device token (matches the plan's sanity cap). */
const MAX_DEVICE_TOKEN_LENGTH = 1024;

/**
 * Authenticate and persist the session token.
 * @throws {AuthError} `'Invalid credentials'` on 401, `'Login failed'` otherwise.
 */
export async function login(email: string, password: string): Promise<AuthUser> {
  // Trusted-device token (ORQ-74): sent on login only. A read failure must never
  // break login — it just means no header (normal limits apply).
  let deviceToken: string | null = null;
  try {
    deviceToken = await getDeviceToken();
  } catch {
    deviceToken = null;
  }
  const headers: Record<string, string> = { 'content-type': 'application/json' };
  if (deviceToken !== null && deviceToken.length > 0) {
    headers['X-Orqafy-Device'] = deviceToken;
  }

  let res: Response;
  try {
    res = await fetch(MOBILE_LOGIN_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify({ email, password }),
    });
  } catch {
    throw new AuthError('Login failed');
  }

  if (res.status === 401) {
    throw new AuthError('Invalid credentials');
  }
  if (res.status === 429) {
    throw await rateLimitError(res);
  }
  if (!res.ok) {
    throw new AuthError('Login failed');
  }

  let data: LoginResponse;
  try {
    data = (await res.json()) as LoginResponse;
  } catch {
    throw new AuthError('Login failed');
  }

  if (typeof data.token !== 'string' || data.token.length === 0) {
    throw new AuthError('Login failed');
  }

  await saveToken(data.token);

  // Overwrite the single device-token slot (last signed-in user). Best effort.
  const issued = data.deviceToken;
  if (typeof issued === 'string' && issued.length > 0 && issued.length <= MAX_DEVICE_TOKEN_LENGTH) {
    try {
      await saveDeviceToken(issued);
    } catch {
      // never fail login over device-token persistence
    }
  }
  return data.user;
}

/** Clear the persisted session token. */
export async function logout(): Promise<void> {
  await clearToken();
}

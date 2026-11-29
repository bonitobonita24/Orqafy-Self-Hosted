// ORQ-69 T6 (D-41): the POST wrapper for `/api/auth/callback/credentials`.
// Order (fail closed at every step, no counter is touched before step 1 passes):
//   1. Origin / Sec-Fetch-Site same-origin check          -> 403 (DoD-9)
//   2. body cap (8 KiB) + urlencoded only                 -> uniform invalid
//   3. attemptPassword (caps, locks, atomic consume, ONE bcrypt)
//   4. blocked/disabled -> 429 + Retry-After, handlers NOT called
//   5. otherwise handlers.POST runs inside throttleAls; on success add the device cookie.
// Every short-circuit answers JSON `{ url: <absolute> }`: next-auth/react `signIn()` does
// `await res.json()` then `new URL(data.url)` (node_modules/next-auth/react.js), so a
// relative url or non-JSON body would throw in the browser.
import { attemptPassword, type AttemptDeps } from './engine';
import { throttleAls } from './context';
import { getClientIp } from './client-ip';
import {
  DEVICE_COOKIE_NAME,
  deviceCookieSetHeader,
  isSecureRequest,
  readDeviceCookie,
  signDeviceCookie,
} from './device-cookie';

export const CREDENTIALS_CALLBACK_PATH = '/api/auth/callback/credentials';
export const MAX_BODY_BYTES = 8 * 1024;

export interface WebLoginDeps {
  attempt: AttemptDeps;
  /** The real Auth.js `handlers.POST`. */
  handlersPost: (req: Request) => Promise<Response>;
}

function jsonResponse(status: number, url: string, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify({ url }), {
    status,
    headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...extra },
  });
}

function requestHost(req: Request): string {
  return req.headers.get('host') ?? new URL(req.url).host;
}

function requestProto(req: Request): string {
  return req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() || 'http';
}

/** Absolute origin for the redirect url in short-circuit responses. */
function baseUrl(req: Request): string {
  const configured = process.env.AUTH_URL;
  if (configured !== undefined && configured !== '') {
    try {
      return new URL(configured).origin;
    } catch {
      /* fall through to the request origin */
    }
  }
  return `${requestProto(req)}://${requestHost(req)}`;
}

function loginUrl(req: Request, params: Record<string, string>): string {
  return `${baseUrl(req)}/login?${new URLSearchParams({ error: 'CredentialsSignin', ...params }).toString()}`;
}

/**
 * Same-origin gate. `Sec-Fetch-Site` is set by the browser and cannot be forged by a
 * cross-site page: when present it must be `same-origin`. Without it, `Origin` must equal
 * the request's own origin. Neither present -> refuse (browsers always send Origin on POST).
 */
export function isSameOriginRequest(req: Request): boolean {
  const site = req.headers.get('sec-fetch-site');
  if (site !== null) return site === 'same-origin';
  const origin = req.headers.get('origin');
  return origin !== null && origin === `${requestProto(req)}://${requestHost(req)}`;
}

/** Reads at most `max` bytes of the body; null when it is larger (never buffers more). */
async function readCapped(req: Request, max: number): Promise<string | null> {
  const declared = Number(req.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > max) return null;
  if (req.body === null) return '';
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > max) {
      // Not awaited: cancelling one branch of a tee'd (cloned) body only settles once the other branch is read or cancelled.
      void reader.cancel().catch(() => undefined);
      return null;
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function uniformInvalid(req: Request): Response {
  // Same shape Auth.js itself answers for a failed credentials login (HTTP 200 + error url).
  return jsonResponse(200, loginUrl(req, { code: 'credentials' }));
}

export async function handleCredentialsPost(req: Request, deps: WebLoginDeps): Promise<Response> {
  // 1. CSRF / cross-site: BEFORE anything is counted or looked up.
  if (!isSameOriginRequest(req)) {
    return jsonResponse(403, loginUrl(req, { code: 'forbidden' }));
  }

  // 2. Body cap, then parse (only the urlencoded form the Auth.js client sends).
  const contentType = req.headers.get('content-type') ?? '';
  if (!contentType.toLowerCase().startsWith('application/x-www-form-urlencoded')) return uniformInvalid(req);
  const text = await readCapped(req.clone(), MAX_BODY_BYTES);
  if (text === null) return uniformInvalid(req);
  const form = new URLSearchParams(text);
  const email = form.get('email') ?? '';
  const password = form.get('password') ?? '';

  // 3. Throttle + the single verify. A store error propagates -> caught below -> 5xx.
  const ip = getClientIp(req);
  const deviceCookie = readDeviceCookie(req.headers.get('cookie')) ?? undefined;
  let verdict;
  try {
    verdict = await attemptPassword(deps.attempt, {
      action: 'web',
      ip,
      email,
      password,
      ...(deviceCookie !== undefined ? { deviceCookie } : {}),
    });
  } catch {
    // Fail closed. Deliberately logs no error object (could echo input) and no body.
    console.error('[login-throttle] web login failed closed: throttle engine error');
    return jsonResponse(500, loginUrl(req, { code: 'server_error' }));
  }

  // 4. Locked / disabled: never reaches Auth.js. The retry seconds ride in the `code`
  //    because the Auth.js client only returns { error, code, status } (not other query params).
  //    `disabled` (engine: only for a CORRECT password on a C24-disabled account) gets its own
  //    code so the page does not say "try again in 1440 minutes"; unknown / wrong-password
  //    responses never take this branch, so DoD-6 holds.
  if (verdict.kind === 'disabled') {
    return jsonResponse(429, loginUrl(req, { code: 'login_disabled' }), {
      'retry-after': String(verdict.retryAfterSec),
    });
  }
  if (verdict.kind === 'blocked') {
    const sec = String(verdict.retryAfterSec);
    return jsonResponse(429, loginUrl(req, { code: `rate_limited_${sec}`, retry: sec }), {
      'retry-after': sec,
    });
  }

  // 5. Auth.js runs with the verdict in ALS; authorize() just reads it.
  const res = await throttleAls.run(verdict, () => deps.handlersPost(req));
  if (verdict.kind !== 'ok' || !res.ok) return res;

  const { config } = deps.attempt;
  const cookie = signDeviceCookie(config.keyring, {
    userId: verdict.user.id,
    passwordChangedAt: verdict.user.passwordChangedAt,
    days: config.deviceCookieDays,
  });
  const headers = new Headers(res.headers);
  headers.append(
    'set-cookie',
    deviceCookieSetHeader(cookie, { days: config.deviceCookieDays, secure: isSecureRequest(req) }),
  );
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers });
}

export { DEVICE_COOKIE_NAME };

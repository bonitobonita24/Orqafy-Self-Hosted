// ORQ-69 T6 (D-41): maps the `signIn(..., { redirect: false })` result to the message the
// login page shows. next-auth/react returns { error, code, status } only, so the wrapper
// encodes the wait in `code` as `rate_limited_<seconds>` (and answers HTTP 429).
export const INVALID_CREDENTIALS_MESSAGE = 'Invalid email or password.';

export const LOGIN_DISABLED_MESSAGE =
  'Password sign-in is turned off for this account after too many failed attempts. Ask an administrator to reset your password.';

export interface SignInResultLike {
  error?: string | null | undefined;
  code?: string | null | undefined;
  status?: number | undefined;
}

export function rateLimitedMessage(retrySeconds: number | null): string {
  if (retrySeconds === null || !Number.isFinite(retrySeconds) || retrySeconds <= 0) {
    return 'Too many attempts. Try again later.';
  }
  const minutes = Math.max(1, Math.ceil(retrySeconds / 60));
  return `Too many attempts. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`;
}

/** null when the sign-in succeeded (no error). */
export function loginErrorMessage(res: SignInResultLike | undefined | null): string | null {
  if (res === undefined || res === null) return null;
  const hasError = res.error !== undefined && res.error !== null;
  const code = res.code ?? '';
  if (code === 'login_disabled') return LOGIN_DISABLED_MESSAGE;
  const limited = res.status === 429 || code === 'rate_limited' || code.startsWith('rate_limited_');
  if (limited) {
    const m = /^rate_limited_(\d{1,9})$/.exec(code);
    return rateLimitedMessage(m !== null ? Number(m[1]) : null);
  }
  return hasError ? INVALID_CREDENTIALS_MESSAGE : null;
}

// Login error copy (ORQ-75, D-41). Strings mirror apps/web/src/app/login/login-error.ts
// (copied, not imported: mobile never depends on web packages).
import { AuthError } from './auth';

const LOGIN_DISABLED_MESSAGE =
  'Password sign-in is turned off for this account after too many failed attempts. Ask an administrator to reset your password.';

function rateLimitedMessage(retrySeconds: number | null): string {
  if (retrySeconds === null || !Number.isFinite(retrySeconds) || retrySeconds <= 0) {
    return 'Too many attempts. Try again later.';
  }
  const minutes = Math.max(1, Math.ceil(retrySeconds / 60));
  return `Too many attempts. Try again in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`;
}

/** Turn a signIn rejection into copy a site worker can act on. */
export function loginErrorMessage(error: unknown): string {
  if (error instanceof AuthError) {
    if (error.kind === 'login_disabled') return LOGIN_DISABLED_MESSAGE;
    if (error.kind === 'rate_limited') return rateLimitedMessage(error.retryAfterSec);
    if (error.kind === 'invalid') return 'Incorrect email or password.';
    return 'Could not reach the server — check your connection.';
  }
  return 'Something went wrong. Please try again.';
}

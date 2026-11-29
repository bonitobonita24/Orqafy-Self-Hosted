// Thin adapter behind the Auth.js Credentials `authorize()` (ORQ-69 T6, D-41).
// ALL throttling and the single password verification happen in the route wrapper
// (`login-throttle/web-login.ts` -> `attemptPassword`); this only turns that verdict
// into the user Auth.js expects. Any non-`ok` verdict, and any call that did not come
// through the wrapper (no ALS store), returns null = ONE uniform CredentialsSignin
// failure: it never distinguishes locked / unknown / wrong password to the client.
import { throttleAls } from './login-throttle/context';

export interface AuthorizedUser {
  id: string;
  name: string | null;
  email: string;
}

export function authorizeFromThrottle(): AuthorizedUser | null {
  const verdict = throttleAls.getStore();
  if (verdict === undefined) {
    // Fail closed: a sign-in that bypassed the throttle wrapper (e.g. a server-side
    // `signIn()` from a server action) must never authenticate.
    console.error('[login-throttle] authorize() called outside the throttled route wrapper; refusing');
    return null;
  }
  if (verdict.kind !== 'ok') return null;
  const { id, name, email } = verdict.user;
  return { id, name, email };
}

// ORQ-69 T6: the login page shows the wait time on a throttled sign-in.
import { describe, expect, it } from 'vitest';
import { LOGIN_DISABLED_MESSAGE, loginErrorMessage } from './login-error';

describe('loginErrorMessage', () => {
  it('429 with the wrapper code -> minutes from the seconds (1800 s = 30 minutes)', () => {
    expect(loginErrorMessage({ error: 'CredentialsSignin', code: 'rate_limited_1800', status: 429 })).toBe(
      'Too many attempts. Try again in 30 minutes.',
    );
  });
  it('rounds up and singularises', () => {
    expect(loginErrorMessage({ error: 'CredentialsSignin', code: 'rate_limited_61', status: 429 })).toBe(
      'Too many attempts. Try again in 2 minutes.',
    );
    expect(loginErrorMessage({ error: 'CredentialsSignin', code: 'rate_limited_5', status: 429 })).toBe(
      'Too many attempts. Try again in 1 minute.',
    );
  });
  it('status 429 without a parsable code -> generic wait message', () => {
    expect(loginErrorMessage({ error: 'CredentialsSignin', code: 'x', status: 429 })).toBe(
      'Too many attempts. Try again later.',
    );
    expect(loginErrorMessage({ error: 'CredentialsSignin', code: 'rate_limited', status: 200 })).toBe(
      'Too many attempts. Try again later.',
    );
  });
  it('login_disabled -> the admin-reset message, never a minutes count', () => {
    const msg = loginErrorMessage({ error: 'CredentialsSignin', code: 'login_disabled', status: 429 });
    expect(msg).toBe(LOGIN_DISABLED_MESSAGE);
    expect(msg).toContain('Ask an administrator to reset your password.');
    expect(msg).not.toMatch(/minute/);
  });
  it('any other failure keeps the generic invalid message', () => {
    expect(loginErrorMessage({ error: 'CredentialsSignin', code: 'credentials', status: 200 })).toBe(
      'Invalid email or password.',
    );
    expect(loginErrorMessage({ error: 'CredentialsSignin', code: 'forbidden', status: 403 })).toBe(
      'Invalid email or password.',
    );
  });
  it('success -> null', () => {
    expect(loginErrorMessage({ error: undefined, status: 200 })).toBeNull();
    expect(loginErrorMessage(undefined)).toBeNull();
  });
});

// ORQ-75 (D-41): login error copy, kept identical to apps/web login-error.ts.
import { describe, expect, it, vi } from 'vitest';

vi.mock('@/config', () => ({ MOBILE_LOGIN_URL: 'http://api.test/api/mobile/login' }));
vi.mock('./token-store', () => ({}));

import { AuthError } from './auth';
import { loginErrorMessage } from './login-message';

const limited = (sec: number | null): AuthError =>
  new AuthError('Login failed', { kind: 'rate_limited', retryAfterSec: sec });

describe('loginErrorMessage', () => {
  it('login_disabled shows the admin-reset copy with no wait time', () => {
    const e = new AuthError('Login failed', { kind: 'login_disabled', retryAfterSec: 600 });
    expect(loginErrorMessage(e)).toBe(
      'Password sign-in is turned off for this account after too many failed attempts. Ask an administrator to reset your password.',
    );
  });

  it('60s -> 1 minute (singular)', () => {
    expect(loginErrorMessage(limited(60))).toBe('Too many attempts. Try again in 1 minute.');
  });

  it('120s -> 2 minutes', () => {
    expect(loginErrorMessage(limited(120))).toBe('Too many attempts. Try again in 2 minutes.');
  });

  it('61s rounds up to 2 minutes', () => {
    expect(loginErrorMessage(limited(61))).toBe('Too many attempts. Try again in 2 minutes.');
  });

  it('5s -> 1 minute (minimum)', () => {
    expect(loginErrorMessage(limited(5))).toBe('Too many attempts. Try again in 1 minute.');
  });

  it('missing, zero or negative Retry-After -> try again later', () => {
    for (const s of [null, 0, -3]) {
      expect(loginErrorMessage(limited(s))).toBe('Too many attempts. Try again later.');
    }
  });

  it('401 -> incorrect email or password', () => {
    expect(loginErrorMessage(new AuthError('Invalid credentials'))).toBe(
      'Incorrect email or password.',
    );
  });

  it('network failure / generic Login failed -> could not reach the server', () => {
    expect(loginErrorMessage(new AuthError('Login failed'))).toBe(
      'Could not reach the server — check your connection.',
    );
  });

  it('unknown error -> generic', () => {
    expect(loginErrorMessage(new Error('x'))).toBe('Something went wrong. Please try again.');
  });
});

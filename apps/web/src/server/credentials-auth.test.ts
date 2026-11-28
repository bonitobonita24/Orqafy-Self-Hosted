// ORQ-69 T6 (D-41): authorize() is a thin reader of the throttle verdict set by the route
// wrapper (login-throttle/web-login.ts). The limiters themselves are tested in
// login-throttle/{engine,dod}.test.ts and app/api/auth/[...nextauth]/route.test.ts.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { authorizeFromThrottle } from './credentials-auth';
import { throttleAls } from './login-throttle/context';
import type { AttemptResult, AttemptUser } from './login-throttle/engine';

const USER: AttemptUser = {
  id: 'u1',
  name: 'Test User',
  email: 'user@example.com',
  isActive: true,
  passwordHash: 'never-returned',
  passwordChangedAt: null,
  passwordLoginDisabledAt: null,
};

afterEach(() => vi.restoreAllMocks());

describe('authorizeFromThrottle', () => {
  it('returns only id/name/email for an ok verdict', () => {
    const out = throttleAls.run({ kind: 'ok', user: USER }, () => authorizeFromThrottle());
    expect(out).toEqual({ id: 'u1', name: 'Test User', email: 'user@example.com' });
  });

  it.each<AttemptResult>([
    { kind: 'invalid' },
    { kind: 'blocked', retryAfterSec: 10 },
    { kind: 'disabled', retryAfterSec: 10 },
  ])('returns null for a %o verdict (one uniform failure)', (verdict) => {
    expect(throttleAls.run(verdict, () => authorizeFromThrottle())).toBeNull();
  });

  it('fails closed (null + console.error) when no wrapper set a verdict, e.g. a server-side signIn()', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    expect(authorizeFromThrottle()).toBeNull();
    expect(err).toHaveBeenCalledTimes(1);
  });
});

// Trusted-device token flow at mobile login (ORQ-74 T2).
//
// `./token-store` (expo-secure-store, native) and `@/config` (path alias, not
// configured in vitest) are mocked; `fetch` is stubbed. The device token is sent
// as `X-Orqafy-Device` on login only and saved from the optional `deviceToken`
// response field. Device-token storage failures must never break login.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { saveToken, clearToken, getDeviceToken, saveDeviceToken } = vi.hoisted(() => ({
  saveToken: vi.fn(),
  clearToken: vi.fn(),
  getDeviceToken: vi.fn(),
  saveDeviceToken: vi.fn(),
}));

vi.mock('@/config', () => ({ MOBILE_LOGIN_URL: 'http://api.test/api/mobile/login' }));
vi.mock('./token-store', () => ({
  saveToken: (...a: unknown[]): unknown => saveToken(...a),
  clearToken: (...a: unknown[]): unknown => clearToken(...a),
  getDeviceToken: (...a: unknown[]): unknown => getDeviceToken(...a),
  saveDeviceToken: (...a: unknown[]): unknown => saveDeviceToken(...a),
}));

import { AuthError, login, logout } from './auth';

const USER = { id: 'u1', name: 'Ann', email: 'a@x.io' };
const fetchMock = vi.fn();

function respond(status: number, body: unknown): void {
  fetchMock.mockResolvedValue({
    status,
    ok: status >= 200 && status < 300,
    json: () => Promise.resolve(body),
  });
}

function sentHeaders(): Record<string, string> {
  const init = fetchMock.mock.calls[0]?.[1] as { headers: Record<string, string> };
  return init.headers;
}

beforeEach(() => {
  vi.clearAllMocks();
  fetchMock.mockReset();
  getDeviceToken.mockResolvedValue(null);
  saveToken.mockResolvedValue(undefined);
  clearToken.mockResolvedValue(undefined);
  saveDeviceToken.mockResolvedValue(undefined);
  vi.stubGlobal('fetch', fetchMock);
});

describe('login — trusted-device token', () => {
  it('sends X-Orqafy-Device when a device token is stored', async () => {
    getDeviceToken.mockResolvedValue('stored-dev');
    respond(200, { token: 'b', user: USER });
    await login('a@x.io', 'pw');
    expect(sentHeaders()['X-Orqafy-Device']).toBe('stored-dev');
  });

  it('omits the header when no device token is stored', async () => {
    respond(200, { token: 'b', user: USER });
    await login('a@x.io', 'pw');
    expect(sentHeaders()).not.toHaveProperty('X-Orqafy-Device');
  });

  it('omits the header (and still logs in) when reading the device token throws', async () => {
    getDeviceToken.mockRejectedValue(new Error('keystore down'));
    respond(200, { token: 'b', user: USER });
    await expect(login('a@x.io', 'pw')).resolves.toEqual(USER);
    expect(sentHeaders()).not.toHaveProperty('X-Orqafy-Device');
  });

  it('saves the bearer and the returned deviceToken once on 200', async () => {
    respond(200, { token: 'b', deviceToken: 'd1', user: USER });
    await login('a@x.io', 'pw');
    expect(saveToken).toHaveBeenCalledWith('b');
    expect(saveDeviceToken).toHaveBeenCalledTimes(1);
    expect(saveDeviceToken).toHaveBeenCalledWith('d1');
  });

  it.each([
    ['absent', undefined],
    ['non-string', 42],
    ['empty', ''],
    ['over 1024 chars', 'x'.repeat(1025)],
  ])('does not save a deviceToken that is %s, login still resolves', async (_n, value) => {
    respond(200, { token: 'b', deviceToken: value, user: USER });
    await expect(login('a@x.io', 'pw')).resolves.toEqual(USER);
    expect(saveDeviceToken).not.toHaveBeenCalled();
  });

  it('login still resolves when saveDeviceToken rejects', async () => {
    saveDeviceToken.mockRejectedValue(new Error('keystore down'));
    respond(200, { token: 'b', deviceToken: 'd1', user: USER });
    await expect(login('a@x.io', 'pw')).resolves.toEqual(USER);
  });

  it('401 throws Invalid credentials and saves no device token', async () => {
    respond(401, { error: 'x', deviceToken: 'd1' });
    await expect(login('a@x.io', 'pw')).rejects.toThrow(new AuthError('Invalid credentials'));
    expect(saveDeviceToken).not.toHaveBeenCalled();
  });

  it('429 throws Login failed (unchanged) and saves no device token', async () => {
    respond(429, { deviceToken: 'd1' });
    await expect(login('a@x.io', 'pw')).rejects.toMatchObject({ message: 'Login failed' });
    expect(saveDeviceToken).not.toHaveBeenCalled();
  });
});

describe('logout', () => {
  it('clears the bearer and leaves the device token alone', async () => {
    await logout();
    expect(clearToken).toHaveBeenCalledTimes(1);
    expect(getDeviceToken).not.toHaveBeenCalled();
    expect(saveDeviceToken).not.toHaveBeenCalled();
  });
});

// ORQ-75: 429 lock / login-disabled responses are typed, not "Login failed".
function respond429(
  body: unknown,
  retryAfter: string | null,
  jsonFails = false,
): void {
  fetchMock.mockResolvedValue({
    status: 429,
    ok: false,
    headers: { get: (n: string): string | null => (n.toLowerCase() === 'retry-after' ? retryAfter : null) },
    json: () => (jsonFails ? Promise.reject(new Error('bad json')) : Promise.resolve(body)),
  });
}

async function failure(): Promise<AuthError> {
  try {
    await login('a@x.io', 'pw');
  } catch (e) {
    if (e instanceof AuthError) return e;
    throw e;
  }
  throw new Error('expected AuthError');
}

describe('login — 429 handling (ORQ-75)', () => {
  it('429 with code login_disabled -> kind login_disabled', async () => {
    respond429({ error: 'off', code: 'login_disabled' }, '600');
    const err = await failure();
    expect(err.kind).toBe('login_disabled');
    expect(err.message).toBe('Login failed');
  });

  it('429 with Retry-After 120 -> rate_limited, retryAfterSec 120', async () => {
    respond429({ error: 'Too many attempts' }, '120');
    const err = await failure();
    expect(err.kind).toBe('rate_limited');
    expect(err.retryAfterSec).toBe(120);
  });

  it('429 without Retry-After -> retryAfterSec null', async () => {
    respond429({ error: 'Too many attempts' }, null);
    const err = await failure();
    expect(err.kind).toBe('rate_limited');
    expect(err.retryAfterSec).toBeNull();
  });

  it('429 with unparseable body -> plain rate_limited', async () => {
    respond429(null, '60', true);
    const err = await failure();
    expect(err.kind).toBe('rate_limited');
    expect(err.retryAfterSec).toBe(60);
  });

  it('401 -> kind invalid; other status and network failure -> kind failed', async () => {
    respond(401, {});
    expect((await failure()).kind).toBe('invalid');
    respond(500, {});
    expect((await failure()).kind).toBe('failed');
    fetchMock.mockRejectedValue(new Error('net'));
    expect((await failure()).kind).toBe('failed');
  });
});

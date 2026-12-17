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
    await expect(login('a@x.io', 'pw')).rejects.toThrow(new AuthError('Login failed'));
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

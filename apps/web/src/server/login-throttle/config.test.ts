// ORQ-69 T3: env contract, floors, key-secret derivation. Secrets must never leak.
import { inspect } from 'node:util';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadLoginThrottleConfig, resetLoginThrottleConfigForTests } from './config';

const SECRET = 'unit-test-key-secret-0123456789abcdef';
const AUTH = 'unit-test-auth-secret-fedcba9876543210';

function cfg(env: Record<string, string | undefined>) {
  return loadLoginThrottleConfig({ NODE_ENV: 'test', LOGIN_THROTTLE_KEY_SECRET: SECRET, ...env });
}

afterEach(() => {
  vi.restoreAllMocks();
  resetLoginThrottleConfigForTests();
});

describe('defaults', () => {
  it('matches the plan table', () => {
    const c = cfg({});
    expect(c.enabled).toBe(true);
    expect(c.a).toEqual({ points: 5, windowS: 900, blockS: 1800 });
    expect(c.b).toEqual({ points: 30, windowS: 1800, blockS: 1800, maxBlockS: 7200 });
    expect(c.b2).toEqual({ points: 300, windowS: 1800 });
    expect(c.c1).toEqual({ points: 10, windowS: 3600, blockS: 3600 });
    expect(c.c24).toEqual({ points: 50, windowS: 86400 });
    expect(c.g).toEqual({ failsPerMin: 100, spikeS: 1800, strictAPoints: 3 });
    expect(c.deviceCookieDays).toBe(90);
    expect(c.keyring.current.kid).toBe('1');
    expect(c.keyring.previous).toBeNull();
  });
});

describe('floors: never weaker silently', () => {
  it('NaN / junk falls back to the default with console.error', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const c = cfg({ LOGIN_THROTTLE_A_POINTS: 'abc', LOGIN_THROTTLE_A_WINDOW_S: '-5', LOGIN_THROTTLE_B_POINTS: '1.5' });
    expect(c.a.points).toBe(5);
    expect(c.a.windowS).toBe(900);
    expect(c.b.points).toBe(30);
    expect(err).toHaveBeenCalled();
  });

  it('weaker-than-default values are replaced by the default with console.error', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    const c = cfg({
      LOGIN_THROTTLE_A_POINTS: '50', // more attempts = weaker
      LOGIN_THROTTLE_A_BLOCK_S: '10', // shorter lock = weaker
      LOGIN_THROTTLE_G_FAILS_PER_MIN: '9999',
      LOGIN_THROTTLE_DEVICE_COOKIE_DAYS: '365',
    });
    expect(c.a.points).toBe(5);
    expect(c.a.blockS).toBe(1800);
    expect(c.g.failsPerMin).toBe(100);
    expect(c.deviceCookieDays).toBe(90);
    expect(err).toHaveBeenCalled();
  });

  it('stricter values are honoured', () => {
    const c = cfg({ LOGIN_THROTTLE_A_POINTS: '3', LOGIN_THROTTLE_A_BLOCK_S: '3600', LOGIN_THROTTLE_DEVICE_COOKIE_DAYS: '7' });
    expect(c.a.points).toBe(3);
    expect(c.a.blockS).toBe(3600);
    expect(c.deviceCookieDays).toBe(7);
  });
});

describe('ENABLED', () => {
  it('false is honoured outside production', () => {
    expect(cfg({ LOGIN_THROTTLE_ENABLED: 'false' }).enabled).toBe(false);
  });
  it('false is ignored in production with console.error', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(cfg({ NODE_ENV: 'production', LOGIN_THROTTLE_ENABLED: 'false' }).enabled).toBe(true);
    expect(err).toHaveBeenCalled();
  });
});

describe('key secret', () => {
  it('derives from AUTH_SECRET with a one-time warn when KEY_SECRET is unset', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const env = { NODE_ENV: 'test', AUTH_SECRET: AUTH } as NodeJS.ProcessEnv;
    const a = loadLoginThrottleConfig(env);
    const b = loadLoginThrottleConfig(env);
    expect(a.keyring.current.secret.reveal()).toBe(b.keyring.current.secret.reveal());
    expect(a.keyring.current.secret.reveal()).not.toBe(AUTH);
    expect(a.keyring.current.secret.reveal().length).toBeGreaterThanOrEqual(32);
    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('throws when neither KEY_SECRET nor AUTH_SECRET is set, without leaking anything', () => {
    expect(() => loadLoginThrottleConfig({ NODE_ENV: 'test' })).toThrow(/LOGIN_THROTTLE_KEY_SECRET/);
  });

  it('previous key needs both secret and id and a different kid', () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(cfg({ LOGIN_THROTTLE_KEY_SECRET_PREV: 'x'.repeat(32) }).keyring.previous).toBeNull();
    expect(cfg({ LOGIN_THROTTLE_KEY_SECRET_PREV: 'x'.repeat(32), LOGIN_THROTTLE_KEY_ID_PREV: '1' }).keyring.previous).toBeNull();
    const ok = cfg({ LOGIN_THROTTLE_KEY_ID: '2', LOGIN_THROTTLE_KEY_SECRET_PREV: 'y'.repeat(32), LOGIN_THROTTLE_KEY_ID_PREV: '1' });
    expect(ok.keyring.current.kid).toBe('2');
    expect(ok.keyring.previous?.kid).toBe('1');
    expect(err).toHaveBeenCalled();
  });

  it('secrets never appear in logged output, JSON, inspect or error strings', () => {
    const prev = 'previous-secret-ABCDEFGHIJKLMNOP';
    const sinks: string[] = [];
    for (const m of ['error', 'warn', 'log'] as const) {
      vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void sinks.push(a.map(String).join(' ')));
    }
    const c = cfg({
      LOGIN_THROTTLE_A_POINTS: 'nope',
      LOGIN_THROTTLE_KEY_ID: '2',
      LOGIN_THROTTLE_KEY_SECRET_PREV: prev,
      LOGIN_THROTTLE_KEY_ID_PREV: '2', // invalid -> logged
    });
    sinks.push(JSON.stringify(c), inspect(c, { depth: 10 }), String(c.keyring.current.secret));
    let thrown = '';
    try {
      loadLoginThrottleConfig({ NODE_ENV: 'test', AUTH_SECRET: '' });
    } catch (e) {
      thrown = String(e);
    }
    sinks.push(thrown);
    const all = sinks.join('\n');
    expect(all).not.toContain(SECRET);
    expect(all).not.toContain(prev);
    expect(all).not.toContain(c.keyring.current.secret.reveal());
  });
});

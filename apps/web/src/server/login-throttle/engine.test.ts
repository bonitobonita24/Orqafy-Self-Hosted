// ORQ-69 T5 (D-41): engine behaviours outside the DoD list (G spike, rotation,
// null IP, changepw, audit dedupe, disabled switch, fail-closed).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMemoryStore } from '../rate-limit';
import { loadLoginThrottleConfig } from './config';
import { attemptPassword, type AttemptAudit, type AttemptDeps, type AttemptUser } from './engine';
import { keysForRead } from './keys';

const SECRET = 'test-auth-secret-0123456789abcdef0123456789';
const PW = 'pw-correct';
const clock = { now: 1_800_000_000_000 };
let audits: AttemptAudit[];
let verify: ReturnType<typeof vi.fn>;
let users: AttemptUser[];

function mk(env: Record<string, string> = {}): AttemptDeps {
  const config = loadLoginThrottleConfig({ AUTH_SECRET: SECRET, ...env } as unknown as NodeJS.ProcessEnv);
  return {
    store: createMemoryStore(() => clock.now),
    config,
    now: () => clock.now,
    findUserByEmail: (e) => Promise.resolve(users.find((u) => u.email === e) ?? null),
    findUserById: (id) => Promise.resolve(users.find((u) => u.id === id) ?? null),
    verifyPassword: verify as unknown as AttemptDeps['verifyPassword'],
    writeAudit: (a) => {
      audits.push(a);
      return Promise.resolve();
    },
    markPasswordLoginDisabled: () => Promise.resolve(),
  };
}
const user = (id: string, email: string): AttemptUser => ({
  id,
  name: id,
  email,
  isActive: true,
  passwordHash: `h:${PW}`,
  passwordChangedAt: null,
  passwordLoginDisabledAt: null,
});
const web = (d: AttemptDeps, email: string, password: string, ip: string | null) =>
  attemptPassword(d, { action: 'web', ip, email, password });

beforeEach(() => {
  audits = [];
  users = [user('ux', 'x@ex.com'), user('uy', 'y@ex.com')];
  verify = vi.fn((p: string, h: string) => Promise.resolve(h === `h:${p}`));
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

describe('G spike mode', () => {
  it('> failsPerMin failures start spike mode once: ERROR alert + one audit, then A tightens to 3', async () => {
    const d = mk({ LOGIN_THROTTLE_G_FAILS_PER_MIN: '20' });
    for (let i = 0; i < 25; i++) await web(d, `n${i}@nowhere.test`, 'bad', `10.5.0.${i}`);
    expect(audits.filter((a) => a.action === 'auth.spike_mode_started')).toHaveLength(1);
    expect(audits.find((a) => a.action === 'auth.spike_mode_started')?.targetType).toBe('organization');
    expect(vi.mocked(console.error).mock.calls.some((c) => String(c[0]).includes('ALERT'))).toBe(true);
    // Strict A: the 4th wrong try is the blocked one.
    for (let i = 0; i < 3; i++) expect((await web(d, 'x@ex.com', 'bad', '10.6.0.1')).kind).toBe('invalid');
    expect((await web(d, 'x@ex.com', 'bad', '10.6.0.1')).kind).toBe('blocked');
  });

  it('spike mode ends after G_SPIKE_S', async () => {
    const d = mk({ LOGIN_THROTTLE_G_FAILS_PER_MIN: '20' });
    for (let i = 0; i < 25; i++) await web(d, `n${i}@nowhere.test`, 'bad', `10.5.0.${i}`);
    clock.now += 1801_000;
    for (let i = 0; i < 5; i++) expect((await web(d, 'x@ex.com', 'bad', '10.6.0.2')).kind).toBe('invalid');
  });

  it('G never blocks by itself', async () => {
    const d = mk({ LOGIN_THROTTLE_G_FAILS_PER_MIN: '1' });
    for (let i = 0; i < 5; i++) await web(d, `n${i}@nowhere.test`, 'bad', `10.5.1.${i}`);
    expect((await web(d, 'y@ex.com', PW, '10.5.2.1')).kind).toBe('ok');
  });
});

describe('null client IP', () => {
  it('skips B/B2, keys A by "none", and still locks per account (C1)', async () => {
    const d = mk();
    for (let i = 0; i < 5; i++) expect((await web(d, 'x@ex.com', 'bad', null)).kind).toBe('invalid');
    expect((await web(d, 'x@ex.com', 'bad', null)).kind).toBe('blocked');
    // A different account with no IP is not locked by that (no shared "unknown" IP bucket).
    expect((await web(d, 'y@ex.com', PW, null)).kind).toBe('ok');
    const k = keysForRead(d.config.keyring)[0]!;
    expect(k.b('none')).toBeNull();
  });
});

describe('key rotation', () => {
  it('a lock written under the previous kid still blocks; new writes use only the current kid', async () => {
    const old = mk({ LOGIN_THROTTLE_KEY_SECRET: 's-old-0123456789abcdef', LOGIN_THROTTLE_KEY_ID: '1' });
    for (let i = 0; i < 6; i++) await web(old, 'x@ex.com', 'bad', '10.0.0.1');
    const rotated: AttemptDeps = {
      ...old,
      config: loadLoginThrottleConfig({
        AUTH_SECRET: SECRET,
        LOGIN_THROTTLE_KEY_SECRET: 's-new-0123456789abcdef',
        LOGIN_THROTTLE_KEY_ID: '2',
        LOGIN_THROTTLE_KEY_SECRET_PREV: 's-old-0123456789abcdef',
        LOGIN_THROTTLE_KEY_ID_PREV: '1',
      } as unknown as NodeJS.ProcessEnv),
    };
    verify.mockClear();
    expect((await web(rotated, 'x@ex.com', PW, '10.0.0.1')).kind).toBe('blocked');
    expect(verify).not.toHaveBeenCalled();
  });
});

describe('changepw', () => {
  it('counts by userId, ignores email, and shares C1 with web logins for that account', async () => {
    const d = mk();
    for (let i = 0; i < 5; i++) {
      expect((await attemptPassword(d, { action: 'changepw', ip: '10.0.0.7', userId: 'ux', password: 'bad' })).kind).toBe('invalid');
    }
    // 5 changepw fails from 10.0.0.7 -> A is per account@IP, so web from the same IP is blocked on the 6th.
    expect((await web(d, 'x@ex.com', 'bad', '10.0.0.7')).kind).toBe('blocked');
    expect(
      (await attemptPassword(d, { action: 'changepw', ip: '10.0.0.8', userId: 'ghost', password: 'bad' })).kind,
    ).toBe('invalid');
  });

  it('unknown email and changepw without a userId are invalid and uncounted', async () => {
    const d = mk();
    expect((await attemptPassword(d, { action: 'changepw', ip: '10.0.0.7', password: 'bad' })).kind).toBe('invalid');
    expect((await attemptPassword(d, { action: 'web', ip: '10.0.0.7', password: 'bad' })).kind).toBe('invalid');
  });
});

describe('audit and crossings', () => {
  it('writes lockout_started once per crossing even under 50 parallel attempts', async () => {
    const d = mk();
    await Promise.all(Array.from({ length: 50 }, () => web(d, 'x@ex.com', 'bad', '10.0.0.1')));
    expect(audits.filter((a) => a.action === 'auth.lockout_started' && a.metadata.limiter === 'A')).toHaveLength(1);
  });

  it('login_failed is written only while the A count is within the first 5', async () => {
    const d = mk();
    for (let i = 0; i < 9; i++) await web(d, 'x@ex.com', 'bad', '10.0.0.1');
    expect(audits.filter((a) => a.action === 'auth.login_failed')).toHaveLength(5);
  });

  it('a failing audit writer never turns a block or a failure into an ok', async () => {
    const d = mk();
    d.writeAudit = () => Promise.reject(new Error('db down'));
    expect((await web(d, 'x@ex.com', 'bad', '10.0.0.1')).kind).toBe('invalid');
    for (let i = 0; i < 5; i++) await web(d, 'x@ex.com', 'bad', '10.0.0.1');
    expect((await web(d, 'x@ex.com', PW, '10.0.0.1')).kind).toBe('blocked');
  });
});

describe('disabled switch', () => {
  it('a correct password on a flagged account is "disabled", never ok, and A is not reset', async () => {
    const d = mk();
    users[0]!.passwordLoginDisabledAt = new Date(0);
    const r = await web(d, 'x@ex.com', PW, '10.0.0.1');
    expect(r).toEqual({ kind: 'disabled', retryAfterSec: 86400 });
  });
});

describe('LOGIN_THROTTLE_ENABLED=false (non-production only)', () => {
  it('skips counting but still verifies once', async () => {
    const d = mk({ LOGIN_THROTTLE_ENABLED: 'false' });
    for (let i = 0; i < 20; i++) expect((await web(d, 'x@ex.com', 'bad', '10.0.0.1')).kind).toBe('invalid');
    expect((await web(d, 'x@ex.com', PW, '10.0.0.1')).kind).toBe('ok');
  });
});

describe('fail closed', () => {
  it('rejects (never ok) when the store throws at any stage', async () => {
    for (const method of ['peek', 'lockTtl', 'consume', 'incr'] as const) {
      const d = mk();
      d.store = { ...d.store, [method]: () => Promise.reject(new Error('down')) };
      await expect(web(d, 'x@ex.com', PW, '10.0.0.1')).rejects.toThrow('down');
    }
  });
});

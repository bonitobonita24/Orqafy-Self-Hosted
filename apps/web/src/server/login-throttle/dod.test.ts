// ORQ-69 T5 (D-41): DI-level Definition-of-Done cases for the throttle engine.
// Each case is named `DoD-<n>` after docs/plans/ORQ-69-login-throttling.md.
// Cases that need the route layer (4, 7, 9, 11, 15) belong to later tasks.
import bcrypt from 'bcryptjs';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import Redis from 'ioredis';
import { createMemoryStore, type RateLimitStore } from '../rate-limit';
import { createValkeyStoreFromClient } from '../rate-limit-valkey-store';
import { loadLoginThrottleConfig, type LoginThrottleConfig } from './config';
import { signDeviceCookie } from './device-cookie';
import { DUMMY_HASH } from './dummy-hash';
import {
  attemptPassword,
  type AttemptAudit,
  type AttemptDeps,
  type AttemptUser,
} from './engine';

const SECRET = 'test-auth-secret-0123456789abcdef0123456789';
const PW = 'correct horse battery';

interface World {
  clock: { now: number };
  config: LoginThrottleConfig;
  store: RateLimitStore;
  users: Map<string, AttemptUser>;
  audits: AttemptAudit[];
  verify: ReturnType<typeof vi.fn>;
  disabledMarks: string[];
  deps: AttemptDeps;
}

function makeUser(id: string, email: string, over: Partial<AttemptUser> = {}): AttemptUser {
  return {
    id,
    name: id,
    email,
    isActive: true,
    passwordHash: `h:${PW}`,
    passwordChangedAt: null,
    passwordLoginDisabledAt: null,
    ...over,
  };
}

function world(store?: RateLimitStore, env: Record<string, string> = {}): World {
  const clock = { now: 1_800_000_000_000 };
  const config = loadLoginThrottleConfig({ AUTH_SECRET: SECRET, ...env } as unknown as NodeJS.ProcessEnv);
  const st = store ?? createMemoryStore(() => clock.now);
  const users = new Map<string, AttemptUser>();
  users.set('x@ex.com', makeUser('ux', 'x@ex.com'));
  users.set('y@ex.com', makeUser('uy', 'y@ex.com'));
  const audits: AttemptAudit[] = [];
  const disabledMarks: string[] = [];
  const verify = vi.fn((plain: string, hash: string) => Promise.resolve(hash === `h:${plain}`));
  const deps: AttemptDeps = {
    store: st,
    config,
    now: () => clock.now,
    findUserByEmail: (email) => Promise.resolve(users.get(email) ?? null),
    findUserById: (id) => Promise.resolve([...users.values()].find((u) => u.id === id) ?? null),
    verifyPassword: verify,
    writeAudit: (a) => {
      audits.push(a);
      return Promise.resolve();
    },
    markPasswordLoginDisabled: (userId) => {
      disabledMarks.push(userId);
      for (const u of users.values()) if (u.id === userId) u.passwordLoginDisabledAt = new Date(clock.now);
      return Promise.resolve();
    },
  };
  return { clock, config, store: st, users, audits, verify, disabledMarks, deps };
}

const web = (w: World, email: string, password: string, ip: string | null, deviceCookie?: string) =>
  attemptPassword(w.deps, {
    action: 'web',
    ip,
    email,
    password,
    ...(deviceCookie !== undefined ? { deviceCookie } : {}),
  });

async function failN(w: World, email: string, ip: string, n: number): Promise<void> {
  for (let i = 0; i < n; i++) await web(w, email, 'wrong', ip);
}

let w: World;
beforeEach(() => {
  w = world();
});

describe('DoD-1 A lock', () => {
  it('the 6th wrong password for X from IP1 is blocked (Retry-After ~1800) and the correct password is refused', async () => {
    for (let i = 0; i < 5; i++) expect((await web(w, 'x@ex.com', 'wrong', '10.0.0.1')).kind).toBe('invalid');
    const sixth = await web(w, 'x@ex.com', 'wrong', '10.0.0.1');
    expect(sixth).toEqual({ kind: 'blocked', retryAfterSec: 1800 });
    w.verify.mockClear();
    const good = await web(w, 'x@ex.com', PW, '10.0.0.1');
    expect(good.kind).toBe('blocked');
    expect(w.verify).not.toHaveBeenCalled();
  });
});

describe('DoD-2 other users unaffected by an A lock', () => {
  it('Y from IP1 still logs in after X is A-locked', async () => {
    await failN(w, 'x@ex.com', '10.0.0.1', 6);
    const y = await web(w, 'y@ex.com', PW, '10.0.0.1');
    expect(y.kind).toBe('ok');
  });
});

describe('DoD-3 B lock + device cookie', () => {
  async function lockIp1(): Promise<void> {
    for (let i = 0; i < 30; i++) await web(w, `u${i}@nowhere.test`, 'wrong', '10.0.0.1');
  }
  const cookieFor = (u: AttemptUser, over: { userId?: string } = {}): string =>
    signDeviceCookie(w.config.keyring, {
      userId: over.userId ?? u.id,
      passwordChangedAt: u.passwordChangedAt,
      days: 90,
      now: w.clock.now,
    });

  it('30 fails from IP1 block Y@IP1; Y@IP2 logs in; a valid device cookie bypasses B', async () => {
    await lockIp1();
    expect((await web(w, 'u31@nowhere.test', 'wrong', '10.0.0.1')).kind).toBe('blocked');
    const blocked = await web(w, 'y@ex.com', PW, '10.0.0.1');
    expect(blocked.kind).toBe('blocked');
    expect((await web(w, 'y@ex.com', PW, '10.0.0.2')).kind).toBe('ok');
    const y = w.users.get('y@ex.com')!;
    expect((await web(w, 'y@ex.com', PW, '10.0.0.1', cookieFor(y))).kind).toBe('ok');
  });

  it('a forged or other-account device cookie does not bypass', async () => {
    await lockIp1();
    const y = w.users.get('y@ex.com')!;
    const x = w.users.get('x@ex.com')!;
    expect((await web(w, 'y@ex.com', PW, '10.0.0.1', cookieFor(x))).kind).toBe('blocked');
    expect((await web(w, 'y@ex.com', PW, '10.0.0.1', `${cookieFor(y)}x`)).kind).toBe('blocked');
    expect((await web(w, 'y@ex.com', PW, '10.0.0.1', 'garbage')).kind).toBe('blocked');
  });

  it('the device cookie never bypasses A', async () => {
    const x = w.users.get('x@ex.com')!;
    await failN(w, 'x@ex.com', '10.0.0.9', 6);
    expect((await web(w, 'x@ex.com', PW, '10.0.0.9', cookieFor(x))).kind).toBe('blocked');
  });

  it('an IPv6 /48 flood trips B2, which the device cookie also bypasses', async () => {
    const w2 = world(undefined, {});
    const y = w2.users.get('y@ex.com')!;
    for (let i = 0; i < 300; i++) {
      // 300 distinct /64s inside one /48, each only ONE fail so B (per /64) never trips.
      await web(w2, `n${i}@nowhere.test`, 'wrong', `2001:db8:1:${(i + 1).toString(16)}::1`);
    }
    const r = await web(w2, 'y@ex.com', PW, '2001:db8:1:ffff::1');
    expect(r.kind).toBe('blocked');
    const c = signDeviceCookie(w2.config.keyring, { userId: y.id, passwordChangedAt: null, days: 90, now: w2.clock.now });
    expect((await web(w2, 'y@ex.com', PW, '2001:db8:1:ffff::1', c)).kind).toBe('ok');
  });

  it('B escalates on a repeat lock within 24 h, capped at 2 h', async () => {
    const lockOnce = async (): Promise<number> => {
      for (let i = 0; i < 30; i++) await web(w, `u${i}@nowhere.test`, 'wrong', '10.0.0.1');
      const r = await web(w, 'u99@nowhere.test', 'wrong', '10.0.0.1');
      if (r.kind !== 'blocked') throw new Error('expected blocked');
      return r.retryAfterSec;
    };
    expect(await lockOnce()).toBe(1800);
    w.clock.now += 1801_000; // lock expired, counter window (1800 s) expired
    expect(await lockOnce()).toBe(3600);
    w.clock.now += 3601_000;
    expect(await lockOnce()).toBe(7200);
    w.clock.now += 7201_000;
    expect(await lockOnce()).toBe(7200);
  });
});

describe('DoD-5 success resets A; B counts failures only', () => {
  it('a success clears A for that account@IP; B keeps its failures (success refunded)', async () => {
    await failN(w, 'x@ex.com', '10.0.0.1', 4);
    expect((await web(w, 'x@ex.com', PW, '10.0.0.1')).kind).toBe('ok');
    // A was reset: 5 more wrong tries are all still plain invalid.
    for (let i = 0; i < 5; i++) expect((await web(w, 'x@ex.com', 'wrong', '10.0.0.1')).kind).toBe('invalid');
    // B keeps counting FAILED attempts only (the success was refunded): 4 + 5 = 9.
    const key = (await import('./keys')).keysForRead(w.config.keyring)[0]!.b('10.0.0.1')!;
    expect((await w.store.peek(key))?.count).toBe(9);
  });
});

describe('DoD-6 uniform responses and exactly one bcrypt per path', () => {
  it('unknown, inactive, disabled+wrong and wrong password all return the identical result, one verify each', async () => {
    w.users.set('off@ex.com', makeUser('uo', 'off@ex.com', { isActive: false }));
    w.users.set('dis@ex.com', makeUser('ud', 'dis@ex.com', { passwordLoginDisabledAt: new Date(0) }));
    const results = [] as unknown[];
    for (const email of ['nobody@ex.com', 'off@ex.com', 'dis@ex.com', 'x@ex.com']) {
      w.verify.mockClear();
      results.push(await web(w, email, 'wrong', `10.1.0.${results.length + 1}`));
      expect(w.verify).toHaveBeenCalledTimes(1);
      const hash = w.verify.mock.calls[0]![1] as string;
      expect(hash).toBe(email === 'dis@ex.com' || email === 'x@ex.com' ? `h:${PW}` : DUMMY_HASH);
    }
    expect(new Set(results.map((r) => JSON.stringify(r))).size).toBe(1);
    expect(results[0]).toEqual({ kind: 'invalid' });
  });

  it('over-long input is invalid, uncounted, and still burns one dummy-hash verify', async () => {
    w.verify.mockClear();
    const r1 = await web(w, `${'a'.repeat(250)}@ex.com`, 'wrong', '10.2.0.1');
    const r2 = await web(w, 'x@ex.com', 'p'.repeat(1025), '10.2.0.1');
    expect(r1).toEqual({ kind: 'invalid' });
    expect(r2).toEqual({ kind: 'invalid' });
    expect(w.verify).toHaveBeenCalledTimes(2);
    expect(w.verify.mock.calls.every((c) => c[1] === DUMMY_HASH)).toBe(true);
    const k = (await import('./keys')).keysForRead(w.config.keyring)[0]!;
    expect(await w.store.peek(k.b('10.2.0.1')!)).toBeNull();
  });

  it('structural: every failing path runs the hash verifier exactly once at the same cost factor, with an identical result', async () => {
    const { hashPassword } = await import('../../lib/password');
    const real = await hashPassword(PW);
    const w2 = world();
    w2.users.set('x@ex.com', makeUser('ux', 'x@ex.com', { passwordHash: real }));
    w2.users.set('off@ex.com', makeUser('uo', 'off@ex.com', { isActive: false, passwordHash: real }));
    w2.users.set('dis@ex.com', makeUser('ud', 'dis@ex.com', { passwordHash: real, passwordLoginDisabledAt: new Date(0) }));
    const spy = vi.fn((p: string, h: string) => bcrypt.compare(p, h));
    w2.deps.verifyPassword = spy;
    const dummyCost = bcrypt.getRounds(DUMMY_HASH);
    expect(bcrypt.getRounds(real)).toBe(dummyCost); // production hash cost == dummy cost
    const results: unknown[] = [];
    for (const email of ['nobody@ex.com', 'off@ex.com', 'dis@ex.com', 'x@ex.com']) {
      spy.mockClear();
      results.push(await web(w2, email, 'wrong', `10.3.0.${results.length + 1}`));
      expect(spy).toHaveBeenCalledTimes(1);
      expect(bcrypt.getRounds(spy.mock.calls[0]![1])).toBe(dummyCost);
    }
    expect(new Set(results.map((r) => JSON.stringify(r))).size).toBe(1);
    expect(results[0]).toEqual({ kind: 'invalid' });
  });

  // Loose wall-clock sanity only (structure above is the real guarantee; a tight
  // ratio on a shared CI box is noise). A 3x gap would mean a path skips bcrypt.
  it('timing sanity: median real-bcrypt time per path stays within 3x', async () => {
    const real = bcrypt.hashSync(PW, 12);
    const w2 = world();
    w2.users.set('x@ex.com', makeUser('ux', 'x@ex.com', { passwordHash: real }));
    w2.users.set('off@ex.com', makeUser('uo', 'off@ex.com', { isActive: false, passwordHash: real }));
    w2.users.set('dis@ex.com', makeUser('ud', 'dis@ex.com', { passwordHash: real, passwordLoginDisabledAt: new Date(0) }));
    w2.deps.verifyPassword = (p, h) => bcrypt.compare(p, h);
    const median = (a: number[]): number => [...a].sort((p, q) => p - q)[Math.floor(a.length / 2)]!;
    const med: number[] = [];
    for (const email of ['nobody@ex.com', 'off@ex.com', 'dis@ex.com', 'x@ex.com']) {
      const t: number[] = [];
      for (let i = 0; i < 7; i++) {
        const s = performance.now();
        await web(w2, email, 'wrong', `10.3.${med.length}.${i}`);
        t.push(performance.now() - s);
      }
      med.push(median(t));
    }
    expect(Math.max(...med) / Math.min(...med)).toBeLessThan(3);
  }, 120_000);
});

describe('DoD-8 parallel wrong passwords', () => {
  const fifty = async (ww: World): Promise<void> => {
    ww.verify.mockClear();
    const res = await Promise.all(Array.from({ length: 50 }, () => web(ww, 'x@ex.com', 'wrong', '10.0.0.1')));
    expect(ww.verify.mock.calls.length).toBeLessThanOrEqual(5);
    expect(res.filter((r) => r.kind === 'blocked').length).toBeGreaterThanOrEqual(45);
  };
  it('memory store: at most 5 of 50 reach verifyPassword', async () => {
    await fifty(w);
  });
  const url = process.env.VALKEY_URL;
  const prefix = `lt-test-${Math.random().toString(36).slice(2, 10)}:`;
  let client: Redis | undefined;
  it.skipIf(url === undefined || url === '')('valkey store: at most 5 of 50 reach verifyPassword', async () => {
    client = new Redis(url as string, { maxRetriesPerRequest: 1, commandTimeout: 2000 });
    const raw = createValkeyStoreFromClient(client);
    const ww = world({
      ...raw,
      consume: (c, l, ...r) => raw.consume(`${prefix}${c}`, `${prefix}${l}`, ...r),
      lockTtl: (k) => raw.lockTtl(`${prefix}${k}`),
      lock: (k, ms) => raw.lock(`${prefix}${k}`, ms),
      incr: (k, ms) => raw.incr(`${prefix}${k}`, ms),
      hit: (k, ms) => raw.hit(`${prefix}${k}`, ms),
      peek: (k) => raw.peek(`${prefix}${k}`),
      reset: (k) => raw.reset(`${prefix}${k}`),
      refund: (k) => raw.refund(`${prefix}${k}`),
    });
    await fifty(ww);
  });
  afterAll(async () => {
    if (client !== undefined) {
      const keys = await client.keys(`${prefix}*`);
      if (keys.length > 0) await client.del(...keys);
      client.disconnect();
    }
  });
});

describe('DoD-12 C1 lock and C24 disable', () => {
  it('10 fails on one account from 10 IPs: the 11th attempt (any IP, correct password) is blocked ~3600 s', async () => {
    for (let i = 0; i < 10; i++) expect((await web(w, 'x@ex.com', 'wrong', `10.9.0.${i}`)).kind).toBe('invalid');
    const r = await web(w, 'x@ex.com', PW, '10.9.1.1');
    expect(r).toEqual({ kind: 'blocked', retryAfterSec: 3600 });
    expect(w.audits.some((a) => a.action === 'auth.lockout_started' && a.metadata.limiter === 'C1')).toBe(true);
  });

  it('50 fails in 24 h set the disable flag; the correct password is then refused; clearing the flag restores login', async () => {
    // Spread over time and IPs so neither A, B nor C1 locks first.
    for (let i = 0; i < 50; i++) {
      w.clock.now += 10 * 60_000; // 6 per hour (< C1 10), 500 min total (< 24 h window)
      const r = await web(w, 'x@ex.com', 'wrong', `10.8.${Math.floor(i / 200)}.${i % 200}`);
      expect(r.kind).toBe('invalid');
    }
    expect(w.disabledMarks).toEqual(['ux']);
    expect(w.audits.some((a) => a.action === 'auth.lockout_started' && a.metadata.limiter === 'C24')).toBe(true);
    const refused = await web(w, 'x@ex.com', PW, '10.7.0.1');
    expect(refused.kind).toBe('disabled');
    // Admin reset (task 4) clears the DB flag + the C24 key; DI-level equivalent:
    w.users.get('x@ex.com')!.passwordLoginDisabledAt = null;
    const k = (await import('./keys')).keysForRead(w.config.keyring)[0]!;
    await w.store.reset(k.c24(k.acctByUserId('ux')));
    expect((await web(w, 'x@ex.com', PW, '10.7.0.2')).kind).toBe('ok');
  });

  it('the disable flag alone (DB) refuses the correct password but answers wrong passwords as plain invalid', async () => {
    w.users.get('x@ex.com')!.passwordLoginDisabledAt = new Date(0);
    expect((await web(w, 'x@ex.com', PW, '10.7.1.1')).kind).toBe('disabled');
    expect((await web(w, 'x@ex.com', 'wrong', '10.7.1.2')).kind).toBe('invalid');
  });
});

describe('DoD-13 email variants share keys', () => {
  it('"  X@Ex.com " and "x@ex.com" count against the same A key; accent variants do not', async () => {
    await web(w, '  X@Ex.com ', 'wrong', '10.0.0.1');
    await web(w, 'x@ex.com', 'wrong', '10.0.0.1');
    await web(w, 'X@EX.COM', 'wrong', '10.0.0.1');
    const k = (await import('./keys')).keysForRead(w.config.keyring)[0]!;
    expect((await w.store.peek(k.a(0, k.acctByUserId('ux'), '10.0.0.1')))?.count).toBe(3);
    // Accent variant: different canonical email, so no DB user and a different (unknown) account key.
    await web(w, 'x@éx.com', 'wrong', '10.0.0.1');
    expect((await w.store.peek(k.a(0, k.acctByUserId('ux'), '10.0.0.1')))?.count).toBe(3);
    expect(k.acctByEmail('x@éx.com')).not.toBe(k.acctByEmail('x@ex.com'));
  });
});

describe('DoD-14 no password, email or body in logs/audit', () => {
  it('a failed login writes nothing sensitive to console.* or audit metadata', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => undefined));
    const secretPw = 'S3cr3t-Literal-Password!';
    for (let i = 0; i < 8; i++) await web(w, 'x@ex.com', secretPw, '10.0.0.1');
    await web(w, 'ghost@ex.com', secretPw, '10.0.0.1');
    const dump = JSON.stringify([spies.map((s) => s.mock.calls), w.audits]);
    for (const s of spies) s.mockRestore();
    expect(dump).not.toContain(secretPw);
    expect(dump).not.toContain('x@ex.com');
    expect(dump).not.toContain('ghost@ex.com');
    expect(dump).not.toContain(SECRET);
    expect(w.audits.length).toBeGreaterThan(0);
  });
});

describe('DoD-10 (engine half) store errors never fail open', () => {
  it('a store that throws makes attemptPassword reject, never return ok', async () => {
    const w2 = world();
    const boom = new Error('store down');
    w2.deps.store = { ...w2.store, consume: () => Promise.reject(boom), lockTtl: () => Promise.reject(boom) };
    await expect(web(w2, 'x@ex.com', PW, '10.0.0.1')).rejects.toThrow('store down');
  });
});

describe('Refund: B/B2/C1/C24 count FAILED attempts only (standard section 1); A is reset on success', () => {
  const keysOf = async () => (await import('./keys')).keysForRead(w.config.keyring)[0]!;

  it('(a) 10 successful logins in 1 h for one account from one IP: the 11th correct login still succeeds (no C1 lock)', async () => {
    for (let i = 0; i < 11; i++) {
      w.clock.now += 1_000;
      expect((await web(w, 'x@ex.com', PW, '10.0.0.1')).kind).toBe('ok');
    }
  });

  it('(b) 31 successful logins from one IP with different accounts are all allowed (no B lock)', async () => {
    for (let i = 0; i < 31; i++) w.users.set(`u${i}@ex.com`, makeUser(`u${i}`, `u${i}@ex.com`));
    for (let i = 0; i < 31; i++) {
      w.clock.now += 1_000;
      expect((await web(w, `u${i}@ex.com`, PW, '10.0.0.7')).kind).toBe('ok');
    }
  });

  it('(c) 4 fails + 1 success + 5 fails on X/IP1: A behaves as before (5 plain invalid, the 6th blocked)', async () => {
    await failN(w, 'x@ex.com', '10.0.0.1', 4);
    expect((await web(w, 'x@ex.com', PW, '10.0.0.1')).kind).toBe('ok');
    for (let i = 0; i < 5; i++) expect((await web(w, 'x@ex.com', 'wrong', '10.0.0.1')).kind).toBe('invalid');
    expect((await web(w, 'x@ex.com', 'wrong', '10.0.0.1')).kind).toBe('blocked');
  });

  it('(c2) after the mix, B/B2/C1/C24 hold exactly the number of FAILED attempts (9), not 10', async () => {
    await failN(w, 'x@ex.com', '10.0.0.1', 4);
    await web(w, 'x@ex.com', PW, '10.0.0.1');
    await failN(w, 'x@ex.com', '10.0.0.1', 5);
    const k = await keysOf();
    const acct = k.acctByUserId('ux');
    expect((await w.store.peek(k.b('10.0.0.1')!))?.count).toBe(9);
    expect(k.b2('10.0.0.1')).toBeNull(); // B2 is the IPv6 /48 limiter
    expect((await w.store.peek(k.c1(0, acct)))?.count).toBe(9);
    expect((await w.store.peek(k.c24(acct)))?.count).toBe(9);
  });

  it('(b2) B2 (IPv6 /48) is refunded too: successes leave it at 0, a failure counts 1', async () => {
    const ip6 = '2001:db8:1:2::5';
    const k = await keysOf();
    const key = k.b2(ip6);
    expect(key).not.toBeNull();
    for (let i = 0; i < 3; i++) expect((await web(w, 'x@ex.com', PW, ip6)).kind).toBe('ok');
    expect((await w.store.peek(key!))?.count ?? 0).toBe(0);
    await web(w, 'x@ex.com', 'wrong', ip6);
    expect((await w.store.peek(key!))?.count).toBe(1);
  });

  it('(e) the refund never drives a counter negative, even after many successes', async () => {
    for (let i = 0; i < 5; i++) await web(w, 'x@ex.com', PW, '10.0.0.1');
    const k = await keysOf();
    const acct = k.acctByUserId('ux');
    for (const key of [k.b('10.0.0.1')!, k.b2('10.0.0.1')!, k.c1(0, acct), k.c24(acct)]) {
      expect((await w.store.peek(key))?.count ?? 0).toBe(0);
    }
  });

  it('never refunds on invalid, blocked or disabled attempts', async () => {
    await failN(w, 'x@ex.com', '10.0.0.1', 6); // 5 invalid + 1 blocked
    const k = await keysOf();
    const acct = k.acctByUserId('ux');
    expect((await w.store.peek(k.b('10.0.0.1')!))?.count).toBe(6); // the 6th crossed A at consume
    w.users.get('x@ex.com')!.passwordLoginDisabledAt = new Date(0);
    const c24Before = (await w.store.peek(k.c24(acct)))?.count;
    expect((await web(w, 'x@ex.com', PW, '10.0.0.2')).kind).toBe('disabled');
    expect((await w.store.peek(k.c24(acct)))?.count).toBe((c24Before ?? 0) + 1);
  });

  it('never refunds G: successes leave the global failure counter untouched', async () => {
    await failN(w, 'x@ex.com', '10.0.0.1', 2);
    const k = await keysOf();
    const before = (await w.store.peek(k.g()))?.count;
    await web(w, 'x@ex.com', PW, '10.0.0.1');
    expect((await w.store.peek(k.g()))?.count).toBe(before);
  });
});

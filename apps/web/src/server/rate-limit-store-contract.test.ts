// ORQ-69 T2 — store contract: atomic `consume` + lock primitives, run as ONE
// table against (1) the memory store, (2) the Valkey store over a fake client
// that interprets the real Lua scripts' semantics, (3) a REAL Valkey when
// `VALKEY_URL` is set (key prefix `lt-test-<rand>:`, cleaned up afterwards).
// Plus the D-41 fail-closed fallback behaviour of `withMemoryFallback`.
import { Redis } from 'ioredis';
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import {
  createMemoryStore,
  withMemoryFallback,
  type RateLimitStore,
} from './rate-limit';
import {
  CONSUME_SCRIPT,
  REFUND_SCRIPT,
  createValkeyStoreFromClient,
  type MinimalRedisClient,
} from './rate-limit-valkey-store';

// ── fake Valkey client: same observable semantics as the Lua scripts ────────
function fakeConsumeClient(now: () => number): MinimalRedisClient {
  const data = new Map<string, { value: number; expiresAt: number | null }>();
  const prune = (k: string): void => {
    const e = data.get(k);
    if (e !== undefined && e.expiresAt !== null && e.expiresAt <= now()) data.delete(k);
  };
  return {
    eval(script: string, _numKeys: number, ...args: Array<string | number>) {
      if (script === CONSUME_SCRIPT) {
        const [ck, lk] = [String(args[0]), String(args[1])];
        const [windowMs, max, blockMs] = [Number(args[2]), Number(args[3]), Number(args[4])];
        prune(lk);
        prune(ck);
        const lock = data.get(lk);
        if (lock !== undefined) {
          const ttl = lock.expiresAt === null ? blockMs : lock.expiresAt - now();
          return Promise.resolve([1, data.get(ck)?.value ?? 0, ttl]);
        }
        const c = data.get(ck) ?? { value: 0, expiresAt: null };
        c.value += 1;
        if (c.value === 1) c.expiresAt = now() + windowMs;
        data.set(ck, c);
        if (c.value > max) {
          data.set(lk, { value: 1, expiresAt: now() + blockMs });
          return Promise.resolve([1, c.value, blockMs]);
        }
        return Promise.resolve([0, c.value, 0]);
      }
      if (script === REFUND_SCRIPT) {
        const key = String(args[0]);
        prune(key);
        const e = data.get(key);
        if (e === undefined || e.value <= 0) return Promise.resolve(0);
        e.value -= 1;
        return Promise.resolve(e.value);
      }
      // hit/incr script: INCR + PEXPIRE on first
      const key = String(args[0]);
      const windowMs = Number(args[1]);
      prune(key);
      const e = data.get(key) ?? { value: 0, expiresAt: null };
      e.value += 1;
      if (e.value === 1) e.expiresAt = now() + windowMs;
      data.set(key, e);
      return Promise.resolve([e.value, e.expiresAt === null ? -1 : e.expiresAt - now()]);
    },
    get(key) {
      prune(key);
      const e = data.get(key);
      return Promise.resolve(e === undefined ? null : String(e.value));
    },
    pttl(key) {
      prune(key);
      const e = data.get(key);
      if (e === undefined) return Promise.resolve(-2);
      return Promise.resolve(e.expiresAt === null ? -1 : e.expiresAt - now());
    },
    del(key) {
      return Promise.resolve(data.delete(key) ? 1 : 0);
    },
    set(key, _value, _px, ms) {
      data.set(key, { value: 1, expiresAt: now() + Number(ms) });
      return Promise.resolve('OK');
    },
  };
}

interface Harness {
  name: string;
  make: (now: () => number) => RateLimitStore;
  /** real servers use wall-clock; the table advances time via `advance`. */
  advance: (ms: number) => Promise<void>;
  prefix: string;
}

let clock = 1_000_000;
const now = (): number => clock;

const harnesses: Harness[] = [
  {
    name: 'memory',
    make: (n) => createMemoryStore(n),
    advance: (ms) => {
      clock += ms;
      return Promise.resolve();
    },
    prefix: 'm:',
  },
  {
    name: 'valkey (fake client)',
    make: (n) => createValkeyStoreFromClient(fakeConsumeClient(n)),
    advance: (ms) => {
      clock += ms;
      return Promise.resolve();
    },
    prefix: 'v:',
  },
];

const realUrl = process.env.VALKEY_URL;
const realPrefix = `lt-test-${Math.random().toString(36).slice(2, 10)}:`;
let realClient: Redis | undefined;
if (realUrl !== undefined && realUrl.length > 0) {
  harnesses.push({
    name: 'valkey (REAL)',
    make: () => {
      realClient = new Redis(realUrl, { maxRetriesPerRequest: 1, commandTimeout: 2000 });
      return createValkeyStoreFromClient(realClient);
    },
    advance: (ms) => new Promise((r) => setTimeout(r, ms)),
    prefix: realPrefix,
  });
}

afterAll(async () => {
  if (realClient !== undefined) {
    const keys = await realClient.keys(`${realPrefix}*`);
    if (keys.length > 0) await realClient.del(...keys);
    realClient.disconnect();
  }
});

describe.each(harnesses)('RateLimitStore contract: $name', (h) => {
  let store: RateLimitStore;
  let n = 0;
  const k = (s: string): string => `${h.prefix}${++n}:${s}`;
  const real = h.name.includes('REAL');
  // Real servers run on wall-clock: use short windows so expiry cases are fast.
  const SHORT = real ? 300 : 1_000;

  beforeEach(() => {
    clock = 1_000_000;
    store = h.make(now);
  });

  it('consume: first max calls pass, the (max+1)th crosses and sets the lock', async () => {
    const [c, l] = [k('c'), k('l')];
    for (let i = 1; i <= 5; i++) {
      const r = await store.consume(c, l, 60_000, 5, 30_000);
      expect(r).toEqual({ blocked: false, count: i, retryAfterMs: 0 });
    }
    const r6 = await store.consume(c, l, 60_000, 5, 30_000);
    expect(r6.blocked).toBe(true);
    expect(r6.count).toBe(6);
    expect(r6.retryAfterMs).toBeGreaterThan(29_000);
    expect(r6.retryAfterMs).toBeLessThanOrEqual(30_000);
  });

  it('consume: while the lock exists it returns blocked WITHOUT incrementing', async () => {
    const [c, l] = [k('c'), k('l')];
    for (let i = 0; i < 6; i++) await store.consume(c, l, 60_000, 5, 30_000);
    const before = (await store.peek(c))?.count;
    for (let i = 0; i < 10; i++) {
      const r = await store.consume(c, l, 60_000, 5, 30_000);
      expect(r.blocked).toBe(true);
      expect(r.retryAfterMs).toBeGreaterThan(0);
    }
    expect((await store.peek(c))?.count).toBe(before);
  });

  it('consume: counter window expiry restarts the count at 1', async () => {
    const [c, l] = [k('c'), k('l')];
    await store.consume(c, l, SHORT, 5, 60_000);
    await store.consume(c, l, SHORT, 5, 60_000);
    await h.advance(SHORT + 100);
    expect((await store.consume(c, l, SHORT, 5, 60_000)).count).toBe(1);
  });

  it('consume: once lock AND window have expired the caller is unblocked with a fresh count', async () => {
    const [c, l] = [k('c'), k('l')];
    for (let i = 0; i < 3; i++) await store.consume(c, l, SHORT, 2, SHORT);
    expect((await store.consume(c, l, SHORT, 2, SHORT)).blocked).toBe(true);
    await h.advance(SHORT + 100);
    const r = await store.consume(c, l, SHORT, 2, SHORT);
    expect(r).toEqual({ blocked: false, count: 1, retryAfterMs: 0 });
  });

  it('consume: lock expired but counter window still open => count > max re-locks (no free retry)', async () => {
    const [c, l] = [k('c'), k('l')];
    for (let i = 0; i < 3; i++) await store.consume(c, l, 60_000, 2, SHORT);
    await h.advance(SHORT + 100);
    expect((await store.consume(c, l, 60_000, 2, SHORT)).blocked).toBe(true);
  });

  it('consume: 50 concurrent calls let EXACTLY max through', async () => {
    const [c, l] = [k('c'), k('l')];
    const results = await Promise.all(
      Array.from({ length: 50 }, () => store.consume(c, l, 60_000, 5, 30_000)),
    );
    const unblocked = results.filter((r) => !r.blocked).length;
    expect(unblocked).toBe(5);
  });

  it('lock/lockTtl: lock sets a TTL, absent key reports 0, expiry returns 0', async () => {
    const l = k('l');
    expect(await store.lockTtl(l)).toBe(0);
    await store.lock(l, SHORT);
    const ttl = await store.lockTtl(l);
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(SHORT);
    await h.advance(SHORT + 100);
    expect(await store.lockTtl(l)).toBe(0);
  });

  it('incr behaves exactly like hit (count + fixed window)', async () => {
    const key = k('i');
    expect((await store.incr(key, 60_000)).count).toBe(1);
    expect((await store.incr(key, 60_000)).count).toBe(2);
    expect((await store.hit(key, 60_000)).count).toBe(3);
  });

  it('refund: decrements by exactly 1 and keeps the window TTL', async () => {
    const key = k('r');
    await store.incr(key, 60_000);
    await store.incr(key, 60_000);
    await store.incr(key, 60_000);
    const before = (await store.peek(key))?.resetAt as number;
    expect(await store.refund(key)).toBe(2);
    const after = await store.peek(key);
    expect(after?.count).toBe(2);
    // same fixed window: resetAt neither pushed out nor dropped (jitter tolerated)
    expect(Math.abs((after?.resetAt as number) - before)).toBeLessThan(200);
  });

  it('refund: never drives a counter negative; an absent key stays absent', async () => {
    const key = k('r0');
    expect(await store.refund(key)).toBe(0);
    expect(await store.peek(key)).toBeNull();
    await store.incr(key, 60_000);
    expect(await store.refund(key)).toBe(0);
    expect(await store.refund(key)).toBe(0);
    expect(await store.refund(key)).toBe(0);
    expect((await store.peek(key))?.count ?? 0).toBe(0);
    // a later incr in the same window counts from the floor, not from a negative
    expect((await store.incr(key, 60_000)).count).toBe(1);
  });

  it('refund: 20 concurrent refunds on a counter of 5 end at exactly 0', async () => {
    const key = k('rc');
    for (let i = 0; i < 5; i++) await store.incr(key, 60_000);
    await Promise.all(Array.from({ length: 20 }, () => store.refund(key)));
    expect((await store.peek(key))?.count ?? 0).toBe(0);
  });

  it('reset clears a lock key too (admin unlock path)', async () => {
    const l = k('l');
    await store.lock(l, 60_000);
    await store.reset(l);
    expect(await store.lockTtl(l)).toBe(0);
  });
});

describe('memory store: bounded Map', () => {
  it('prunes expired entries first, then drops oldest, logging console.error', async () => {
    const err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let t = 1_000;
    const store = createMemoryStore(() => t, 10);
    for (let i = 0; i < 10; i++) await store.hit(`old:${i}`, 100);
    t += 200; // all expired: inserting prunes, no drop, no error
    await store.hit('fresh:0', 100_000);
    expect(err).not.toHaveBeenCalled();
    for (let i = 1; i < 10; i++) await store.hit(`fresh:${i}`, 100_000);
    await store.hit('fresh:overflow', 100_000); // 11th live entry -> drop oldest
    expect(err).toHaveBeenCalled();
    expect(await store.peek('fresh:0')).toBeNull();
    expect((await store.peek('fresh:overflow'))?.count).toBe(1);
    err.mockRestore();
  });
});

describe('withMemoryFallback (D-41: same limits, ERROR log, never skip limiting)', () => {
  let err: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    err = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterEach(() => {
    err.mockRestore();
  });

  function dead(): RateLimitStore {
    const fail = (): Promise<never> => Promise.reject(new Error('valkey down'));
    return { hit: fail, peek: fail, reset: fail, consume: fail, lock: fail, lockTtl: fail, incr: fail, refund: fail };
  }

  it('DoD-10 store half: a throwing primary => memory enforces the SAME limit (6th blocked)', async () => {
    const store = withMemoryFallback(dead(), createMemoryStore(now));
    const [c, l] = ['c', 'l'];
    const results = [];
    for (let i = 0; i < 6; i++) results.push(await store.consume(c, l, 60_000, 5, 30_000));
    expect(results.slice(0, 5).every((r) => !r.blocked)).toBe(true);
    expect(results[5]?.blocked).toBe(true);
    expect(err).toHaveBeenCalled();
  });

  it('forwards lock/lockTtl/incr/peek/reset to memory as well', async () => {
    const fb = createMemoryStore(now);
    const store = withMemoryFallback(dead(), fb);
    await store.lock('lk', 5_000);
    expect(await store.lockTtl('lk')).toBeGreaterThan(0);
    expect((await store.incr('ik', 5_000)).count).toBe(1);
    expect((await store.peek('ik'))?.count).toBe(1);
    await store.reset('lk');
    expect(await store.lockTtl('lk')).toBe(0);
    await store.incr('rk', 5_000);
    await store.incr('rk', 5_000);
    expect(await store.refund('rk')).toBe(1);
  });

  it('logs at ERROR level, throttled to one line per 60s per wrapper', async () => {
    let t = 0;
    const store = withMemoryFallback(dead(), createMemoryStore(now), () => t);
    await store.hit('a', 1000);
    await store.hit('b', 1000);
    await store.consume('c', 'l', 1000, 5, 1000);
    expect(err).toHaveBeenCalledTimes(1);
    t += 61_000;
    await store.hit('c', 1000);
    expect(err).toHaveBeenCalledTimes(2);
  });

  it('a healthy primary is used directly (no fallback state, no ERROR)', async () => {
    const primary = createMemoryStore(now);
    const fb = createMemoryStore(now);
    const store = withMemoryFallback(primary, fb);
    await store.consume('c', 'l', 1000, 5, 1000);
    expect(await primary.peek('c')).not.toBeNull();
    expect(await fb.peek('c')).toBeNull();
    expect(err).not.toHaveBeenCalled();
  });
});

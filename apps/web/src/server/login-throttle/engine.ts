// ORQ-69 T5 (D-41): the login throttle engine. ONE function, `attemptPassword`,
// runs every password check (web credentials, mobile login, changePassword):
//   input caps -> user lookup -> lock pre-check (B2, B, C1, A, never counting)
//   -> atomic consume (G state, B2, B, C24, C1, A) BEFORE verifying
//   -> exactly one bcrypt compare -> reset A on success only.
// Everything external (store, DB lookups, bcrypt, audit, the C24 DB flag) is
// injected, so the engine is unit-testable and has no DB/Next import.
// Never fails open: a store error propagates (the caller returns 5xx); there is
// no catch that returns `ok`. Never logs the password, the email or a body.
import type { RateLimitStore } from '../rate-limit';
import type { LoginThrottleConfig } from './config';
import { verifyDeviceCookie } from './device-cookie';
import { DUMMY_HASH } from './dummy-hash';
import { canonicalEmail, hmacHex, keysForRead, type LoginKeys } from './keys';

export const MAX_PASSWORD_BYTES = 1024;
/** bcrypt only reads the first 72 bytes, so the dummy compare never needs more. */
const DUMMY_INPUT_CHARS = 72;

export interface AttemptUser {
  id: string;
  name: string | null;
  email: string;
  isActive: boolean;
  passwordHash: string;
  passwordChangedAt: Date | null;
  /** DB flag `User.passwordLoginDisabledAt` (task 4). */
  passwordLoginDisabledAt: Date | null;
}

export interface AttemptAudit {
  /** null: the actor is unauthenticated. */
  userId: string | null;
  action: 'auth.login_failed' | 'auth.lockout_started' | 'auth.spike_mode_started';
  targetType: 'user' | 'organization';
  targetId?: string;
  ip?: string | null;
  metadata: Record<string, string | number | boolean>;
}

export interface AttemptDeps {
  store: RateLimitStore;
  config: LoginThrottleConfig;
  findUserByEmail(canonicalEmail: string): Promise<AttemptUser | null>;
  findUserById(userId: string): Promise<AttemptUser | null>;
  verifyPassword(plain: string, hash: string): Promise<boolean>;
  writeAudit(entry: AttemptAudit): Promise<void>;
  /** Persists `User.passwordLoginDisabledAt = now` (C24 crossing). */
  markPasswordLoginDisabled(userId: string): Promise<void>;
  /** Injectable clock (ms), for tests. Defaults to `Date.now`. */
  now?: () => number;
}

export interface AttemptInput {
  action: 'web' | 'mobile' | 'changepw';
  /** Canonical client IP from `getClientIp`; null when unknown. */
  ip: string | null;
  /** Required for web/mobile. */
  email?: string;
  /** Required for changepw. */
  userId?: string;
  password: string;
  /** Raw `orq_td` cookie value, if the request carried one. */
  deviceCookie?: string;
}

export type AttemptResult =
  | { kind: 'ok'; user: AttemptUser }
  | { kind: 'invalid' }
  | { kind: 'blocked'; retryAfterSec: number }
  | { kind: 'disabled'; retryAfterSec: number };

const INVALID: AttemptResult = { kind: 'invalid' };

function secs(ms: number): number {
  return Math.max(1, Math.ceil(ms / 1000));
}

export async function attemptPassword(deps: AttemptDeps, input: AttemptInput): Promise<AttemptResult> {
  const { store, config } = deps;
  const now = deps.now ?? Date.now;

  // 1. Input caps: uncounted, but the same single bcrypt cost as any other path.
  const email = input.action === 'changepw' ? null : canonicalEmail(input.email ?? '');
  const hasSubject = input.action === 'changepw' ? (input.userId ?? '') !== '' : email !== null;
  if (!hasSubject || Buffer.byteLength(input.password, 'utf8') > MAX_PASSWORD_BYTES) {
    await deps.verifyPassword(input.password.slice(0, DUMMY_INPUT_CHARS), DUMMY_HASH);
    return INVALID;
  }

  // 2. Look up the user (changepw: by id).
  const user =
    input.action === 'changepw'
      ? await deps.findUserById(input.userId as string)
      : await deps.findUserByEmail(email as string);
  const hashToCheck = user !== null && user.isActive ? user.passwordHash : DUMMY_HASH;

  if (!config.enabled) {
    const okOff = await deps.verifyPassword(input.password, hashToCheck);
    return okOff && user !== null && user.isActive ? { kind: 'ok', user } : INVALID;
  }

  const readKeys = keysForRead(config.keyring);
  const cur = readKeys[0] as LoginKeys;
  const ip = input.ip;
  const ipKey = ip ?? 'none';
  const acctFor = (k: LoginKeys): string =>
    user !== null
      ? k.acctByUserId(user.id)
      : input.action === 'changepw'
        ? k.acctByUserId(input.userId as string)
        : (k.acctByEmail(email as string) as string);

  // 3. Resolve acct + gen per key id (rotation: old kid is read-only).
  const acct = new Map<LoginKeys, string>();
  const gen = new Map<LoginKeys, number>();
  for (const k of readKeys) {
    const a = acctFor(k);
    acct.set(k, a);
    gen.set(k, (await store.peek(k.gen(a)))?.count ?? 0);
  }

  // The device cookie skips B and B2 only, and only for a known user.
  const bypassIp =
    user !== null &&
    ip !== null &&
    input.deviceCookie !== undefined &&
    verifyDeviceCookie(config.keyring, input.deviceCookie, {
      userId: user.id,
      passwordChangedAt: user.passwordChangedAt,
      now: now(),
    });
  const useIpLimiters = ip !== null && !bypassIp;

  // 4. Pre-check: any live lock (current OR previous kid) -> blocked, nothing counted.
  let lockedMs = 0;
  let spike = false;
  for (const k of readKeys) {
    const counters: string[] = [];
    if (useIpLimiters) {
      const b2 = k.b2(ip);
      if (b2 !== null) counters.push(b2);
      const b = k.b(ip);
      if (b !== null) counters.push(b);
    }
    const a = acct.get(k) as string;
    const g = gen.get(k) as number;
    counters.push(k.c1(g, a), k.a(g, a, ipKey));
    for (const c of counters) lockedMs = Math.max(lockedMs, await store.lockTtl(k.lockOf(c)));
    if ((await store.lockTtl(k.gSpike())) > 0) spike = true;
  }
  if (lockedMs > 0) return { kind: 'blocked', retryAfterSec: secs(lockedMs) };

  // 5. Atomic consume BEFORE verify, cheapest/broadest first. Count per attempt.
  const accountRef = acct.get(cur) as string;
  const curGen = gen.get(cur) as number;
  let blockedMs = 0;
  let aCount = 0;

  const audit = async (entry: AttemptAudit): Promise<void> => {
    try {
      await deps.writeAudit(entry);
    } catch {
      console.error('[login-throttle] audit write failed');
    }
  };
  const claimCrossing = async (counterKey: string, blockMs: number): Promise<boolean> =>
    (await store.incr(`${counterKey}:xing`, blockMs)).count === 1;

  const consume = async (
    limiter: 'A' | 'B' | 'B2' | 'C1',
    counterKey: string,
    windowS: number,
    max: number,
    blockS: number,
    escalate?: { key: string; maxBlockS: number },
  ): Promise<number> => {
    const lockKey = cur.lockOf(counterKey);
    const r = await store.consume(counterKey, lockKey, windowS * 1000, max, blockS * 1000);
    if (!r.blocked) return r.count;
    let retryMs = r.retryAfterMs;
    // Exactly one caller sees count === max + 1 AND wins the claim: that is the crossing.
    if (r.count === max + 1 && (await claimCrossing(counterKey, blockS * 1000))) {
      if (escalate !== undefined) {
        const n = (await store.incr(escalate.key, 86_400_000)).count;
        const block = Math.min(blockS * 2 ** (n - 1), escalate.maxBlockS);
        if (block > blockS) {
          await store.lock(lockKey, block * 1000);
          retryMs = block * 1000;
        }
      }
      await audit({
        userId: null,
        action: 'auth.lockout_started',
        targetType: 'user',
        ...(user !== null ? { targetId: user.id } : {}),
        ip,
        metadata: { limiter, until: new Date(now() + retryMs).toISOString() },
      });
    }
    blockedMs = Math.max(blockedMs, retryMs);
    return r.count;
  };

  if (useIpLimiters) {
    const b2 = cur.b2(ip);
    if (b2 !== null) await consume('B2', b2, config.b2.windowS, config.b2.points, config.b2.windowS);
    const b = cur.b(ip);
    const esc = cur.bEsc(ip);
    if (b !== null && esc !== null) {
      await consume('B', b, config.b.windowS, config.b.points, config.b.blockS, {
        key: esc,
        maxBlockS: config.b.maxBlockS,
      });
    }
  }
  const c24Count = (await store.incr(cur.c24(accountRef), config.c24.windowS * 1000)).count;
  await consume('C1', cur.c1(curGen, accountRef), config.c1.windowS, config.c1.points, config.c1.blockS);
  aCount = await consume(
    'A',
    cur.a(curGen, accountRef, ipKey),
    config.a.windowS,
    spike ? config.g.strictAPoints : config.a.points,
    config.a.blockS,
  );
  if (blockedMs > 0) return { kind: 'blocked', retryAfterSec: secs(blockedMs) };

  // 6. Verify: exactly one compare. Unknown / inactive users burn DUMMY_HASH.
  const verified = await deps.verifyPassword(input.password, hashToCheck);
  const disabledNow = user !== null && (user.passwordLoginDisabledAt !== null || c24Count > config.c24.points);

  if (verified && user !== null && user.isActive) {
    // Never accept a valid password on a disabled account (no refund: it stays counted).
    if (disabledNow) return { kind: 'disabled', retryAfterSec: config.c24.windowS };
    // B/B2/C1/C24 were reserved before verify (parallel-race guard) but count
    // FAILED attempts only (standard section 1): give this attempt's 1 point
    // back. Never G (failures only already), never on invalid/blocked/disabled.
    if (useIpLimiters) {
      const b2 = cur.b2(ip);
      if (b2 !== null) await store.refund(b2);
      const b = cur.b(ip);
      if (b !== null) await store.refund(b);
    }
    await store.refund(cur.c24(accountRef));
    await store.refund(cur.c1(curGen, accountRef));
    for (const k of readKeys) {
      await store.reset(k.a(gen.get(k) as number, acct.get(k) as string, ipKey));
    }
    return { kind: 'ok', user };
  }

  // 7. Failure bookkeeping.
  if (aCount <= config.a.points) {
    await audit({
      userId: null,
      action: 'auth.login_failed',
      targetType: 'user',
      ...(user !== null ? { targetId: user.id } : {}),
      ip,
      metadata: {
        action: input.action,
        acctHash: hmacHex(config.keyring.current.secret.reveal(), 'acct-audit', accountRef).slice(0, 16),
      },
    });
  }
  if (user !== null && c24Count >= config.c24.points && user.passwordLoginDisabledAt === null) {
    await deps.markPasswordLoginDisabled(user.id);
    await audit({
      userId: null,
      action: 'auth.lockout_started',
      targetType: 'user',
      targetId: user.id,
      ip,
      metadata: { limiter: 'C24', until: 'admin-reset' },
    });
  }
  const g = await store.incr(cur.g(), 60_000);
  if (!spike && g.count > config.g.failsPerMin) {
    const spikeMs = config.g.spikeS * 1000;
    if (await claimCrossing(cur.gSpike(), spikeMs)) {
      await store.lock(cur.gSpike(), spikeMs);
      console.error(
        `[login-throttle] ALERT global failed-login spike (${g.count}/min > ${config.g.failsPerMin}); strict limiter A for ${config.g.spikeS}s`,
      );
      await audit({
        userId: null,
        action: 'auth.spike_mode_started',
        targetType: 'organization',
        metadata: { failsPerMin: g.count, until: new Date(now() + spikeMs).toISOString() },
      });
    }
  }
  return INVALID;
}

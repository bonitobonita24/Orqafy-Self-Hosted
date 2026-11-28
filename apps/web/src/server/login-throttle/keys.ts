// ORQ-69 T3 (D-41): store-key builders for limiters A / B / B2 / C1 / C24 / G.
// Every identifier (account, IP) is an HMAC-SHA256 under the key id's secret, so
// a Valkey dump reveals neither emails nor addresses, and rotating the key id
// orphans old counters. `H` below = HMAC-SHA256(secret, "key\0" + value), hex.
import { createHmac } from 'node:crypto';
import type { KeyMaterial, Keyring } from './config';
import { ipv6Prefix } from './client-ip';

const MAX_EMAIL_BYTES = 254;

/**
 * `trim().toLowerCase()`, matching the DB lookup in credentials-auth.ts. No accent
 * folding (Postgres email is a case-sensitive unique column). Returns null when
 * empty or longer than 254 bytes (UTF-8): callers treat that as `invalid`.
 */
export function canonicalEmail(raw: string): string | null {
  const e = raw.trim().toLowerCase();
  if (e === '' || Buffer.byteLength(e, 'utf8') > MAX_EMAIL_BYTES) return null;
  return e;
}

export function hmacHex(secret: string, purpose: string, value: string): string {
  return createHmac('sha256', secret).update(`${purpose}\0${value}`).digest('hex');
}

export interface LoginKeys {
  readonly kid: string;
  /** Account ref for a known user. */
  acctByUserId(userId: string): string;
  /** Account ref for an email that may not exist; null if the email is invalid/too long. */
  acctByEmail(email: string): string | null;
  /** Limiter A (account @ IP). Pass `'none'` for ip when the client IP is unknown. */
  a(gen: number, acct: string, ip: string): string;
  /** Limiter B (IPv4, or IPv6 /64). Null when `ip` is not a valid IP. */
  b(ip: string): string | null;
  /** B escalation counter (repeat locks within 24 h). */
  bEsc(ip: string): string | null;
  /** Limiter B2 (IPv6 /48). Null for IPv4 or invalid IPs. */
  b2(ip: string): string | null;
  c1(gen: number, acct: string): string;
  c24(acct: string): string;
  /** Global fail counter. */
  g(): string;
  /** Global spike-mode flag. */
  gSpike(): string;
  /** Per-account generation counter. */
  gen(acct: string): string;
  /** Lock key paired with a counter key (for `consume(counterKey, lockKey, ...)`). */
  lockOf(counterKey: string): string;
}

export function buildKeys(material: KeyMaterial): LoginKeys {
  const { kid } = material;
  const h = (v: string): string => hmacHex(material.secret.reveal(), 'key', v);
  const p = `lt:v${kid}`;
  const v6 = (ip: string, bits: 64 | 48): string | null => {
    const prefix = ipv6Prefix(ip, bits);
    return prefix;
  };
  return {
    kid,
    acctByUserId: (userId) => `u_${userId}`,
    acctByEmail: (email) => {
      const c = canonicalEmail(email);
      return c === null ? null : `e_${h(`email:${c}`)}`;
    },
    a: (gen, acct, ip) => `${p}:a:g${gen}:${acct}:${h(`ip:${ip}`)}`,
    b: (ip) => {
      const x = v6(ip, 64);
      return x === null ? null : `${p}:b:${h(`ip:${x}`)}`;
    },
    bEsc: (ip) => {
      const x = v6(ip, 64);
      return x === null ? null : `${p}:b:esc:${h(`ip:${x}`)}`;
    },
    b2: (ip) => {
      const x = v6(ip, 48);
      // IPv4 returns itself from ipv6Prefix; B2 is IPv6-only.
      return x === null || !x.includes(':') ? null : `${p}:b2:${h(`ip:${x}`)}`;
    },
    c1: (gen, acct) => `${p}:c1:g${gen}:${acct}`,
    c24: (acct) => `${p}:c24:${acct}`,
    g: () => `${p}:g`,
    gSpike: () => `${p}:g:spike`,
    gen: (acct) => `${p}:gen:${acct}`,
    lockOf: (counterKey) => `${counterKey}:lock`,
  };
}

/**
 * Builders for lock checks: current kid first, then the previous kid while a
 * rotation is in progress. Consumes/writes use ONLY `buildKeys(keyring.current)`.
 */
export function keysForRead(keyring: Keyring): LoginKeys[] {
  const out = [buildKeys(keyring.current)];
  if (keyring.previous !== null) out.push(buildKeys(keyring.previous));
  return out;
}

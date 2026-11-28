// ORQ-69 T1: trusted client-IP resolution for the login throttle and audit rows.
//
// The peer address is NEVER read from a client-controllable header. The custom
// server (apps/web/server.mjs) overwrites `x-orqafy-peer-ip` with the TCP
// socket's remote address on every request. Forwarding headers (X-Forwarded-For)
// are honoured only when that peer is in LOGIN_THROTTLE_TRUSTED_PROXIES.
import { BlockList, isIP } from 'node:net';

export const PEER_HEADER = 'x-orqafy-peer-ip';

/** Expand any valid IPv6 literal to 8 numeric groups; null if invalid. */
function expandV6(ip: string): number[] | null {
  let s = ip;
  // Trailing dotted-quad (e.g. ::ffff:1.2.3.4) -> two hex groups.
  const lastColon = s.lastIndexOf(':');
  const tail = s.slice(lastColon + 1);
  if (tail.includes('.')) {
    if (isIP(tail) !== 4) return null;
    const o = tail.split('.').map(Number) as [number, number, number, number];
    s = `${s.slice(0, lastColon + 1)}${((o[0] << 8) | o[1]).toString(16)}:${((o[2] << 8) | o[3]).toString(16)}`;
  }
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const parse = (part: string): number[] | null => {
    if (part === '') return [];
    const out: number[] = [];
    for (const g of part.split(':')) {
      if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
      out.push(parseInt(g, 16));
    }
    return out;
  };
  const head = parse(halves[0] ?? '');
  if (head === null) return null;
  if (halves.length === 1) return head.length === 8 ? head : null;
  const rest = parse(halves[1] ?? '');
  if (rest === null) return null;
  const missing = 8 - head.length - rest.length;
  if (missing < 1) return null;
  return [...head, ...new Array<number>(missing).fill(0), ...rest];
}

/** Longest-zero-run compression, RFC 5952 style. */
function formatV6(g: number[]): string {
  let bestStart = -1;
  let bestLen = 0;
  for (let i = 0; i < 8; ) {
    if (g[i] !== 0) {
      i += 1;
      continue;
    }
    let j = i;
    while (j < 8 && g[j] === 0) j += 1;
    if (j - i > bestLen) {
      bestStart = i;
      bestLen = j - i;
    }
    i = j;
  }
  const hex = g.map((n) => n.toString(16));
  if (bestLen < 2) return hex.join(':');
  const left = hex.slice(0, bestStart).join(':');
  const right = hex.slice(bestStart + bestLen).join(':');
  return `${left}::${right}`;
}

/**
 * Canonical form of an IP literal: lowercase, zone id stripped, v4-mapped IPv6
 * collapsed to IPv4, IPv6 compressed. Null when the input is not an IP.
 */
export function canonicalIp(raw: string): string | null {
  const trimmed = raw.trim().toLowerCase();
  if (trimmed === '') return null;
  const noZone = trimmed.split('%')[0] ?? '';
  if (isIP(noZone) === 4) return noZone;
  const g = expandV6(noZone);
  if (g === null || isIP(noZone) !== 6) return null;
  if (g.slice(0, 5).every((n) => n === 0) && g[5] === 0xffff) {
    const hi = g[6] ?? 0;
    const lo = g[7] ?? 0;
    return `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
  }
  return formatV6(g);
}

/** Network prefix of an IPv6 address (`2001:db8:1:2::/64`); IPv4 returns itself. */
export function ipv6Prefix(ip: string, bits: 64 | 48): string | null {
  const c = canonicalIp(ip);
  if (c === null) return null;
  if (isIP(c) === 4) return c;
  const g = expandV6(c);
  if (g === null) return null;
  const keep = bits / 16;
  const masked = g.map((n, i) => (i < keep ? n : 0));
  return `${formatV6(masked)}/${bits}`;
}

let cachedKey: string | undefined;
let cachedList: BlockList | undefined;

/** Parse LOGIN_THROTTLE_TRUSTED_PROXIES (comma-separated IPs / CIDRs). Invalid entries are skipped. */
function trustedProxies(): BlockList {
  const raw = process.env.LOGIN_THROTTLE_TRUSTED_PROXIES ?? '';
  if (cachedList !== undefined && cachedKey === raw) return cachedList;
  const list = new BlockList();
  for (const entry of raw.split(',')) {
    const e = entry.trim();
    if (e === '') continue;
    const [addr = '', prefixRaw] = e.split('/');
    const ip = canonicalIp(addr);
    if (ip === null) continue;
    const family = isIP(ip) === 4 ? 'ipv4' : 'ipv6';
    const max = family === 'ipv4' ? 32 : 128;
    if (prefixRaw === undefined) {
      list.addAddress(ip, family);
      continue;
    }
    const prefix = Number(prefixRaw);
    if (!Number.isInteger(prefix) || prefix < 0 || prefix > max) continue;
    list.addSubnet(ip, prefix, family);
  }
  cachedKey = raw;
  cachedList = list;
  return list;
}

function isTrusted(list: BlockList, ip: string): boolean {
  return list.check(ip, isIP(ip) === 4 ? 'ipv4' : 'ipv6');
}

/**
 * The client IP, or null when it cannot be established. Never returns a
 * placeholder string. XFF / X-Real-IP are ignored unless the TCP peer is a
 * configured trusted proxy.
 */
export function getClientIp(req: Request): string | null {
  const peer = canonicalIp(req.headers.get(PEER_HEADER) ?? '');
  if (peer === null) return null;
  const trusted = trustedProxies();
  if (!isTrusted(trusted, peer)) return peer;

  const xff = req.headers.get('x-forwarded-for');
  if (xff === null) return peer;
  const entries = xff.split(',').map((e) => e.trim());
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    const ip = canonicalIp(entries[i] ?? '');
    if (ip === null) return peer; // malformed hop: do not guess
    if (!isTrusted(trusted, ip)) return ip;
  }
  return peer;
}

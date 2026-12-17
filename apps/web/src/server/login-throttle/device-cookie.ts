// ORQ-69 T3 (D-41): signed, httpOnly, account-scoped trusted-device cookie.
// It lets a device that already signed in skip the IP limiters B/B2 only. Format:
//   orq_td = base64url(JSON{uid, pca, exp, kid}) + "." + base64url(HMAC-SHA256)
// bound to User.id and passwordChangedAt (a password change invalidates it),
// signed under the kid's secret with purpose label "device", verified in constant time.
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { Keyring } from './config';

export const DEVICE_COOKIE_NAME = 'orq_td';
/** Mobile transport (ORQ-74): same token value as `orq_td`, carried in a request header. */
export const DEVICE_HEADER_NAME = 'x-orqafy-device';
const PURPOSE = 'device';
const MAX_COOKIE_CHARS = 1024;

interface Payload {
  uid: string;
  /** passwordChangedAt epoch ms, 0 when never changed. */
  pca: number;
  /** Expiry epoch ms. */
  exp: number;
  kid: string;
}

export interface DeviceBinding {
  userId: string;
  passwordChangedAt: Date | null;
}

function sig(secret: string, payloadB64: string): Buffer {
  return createHmac('sha256', secret).update(`${PURPOSE}\0${payloadB64}`).digest();
}

export function signDeviceCookie(
  keyring: Keyring,
  input: DeviceBinding & { days: number; now?: number },
): string {
  const now = input.now ?? Date.now();
  const payload: Payload = {
    uid: input.userId,
    pca: input.passwordChangedAt?.getTime() ?? 0,
    exp: now + input.days * 86_400_000,
    kid: keyring.current.kid,
  };
  const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `${body}.${sig(keyring.current.secret.reveal(), body).toString('base64url')}`;
}

export function verifyDeviceCookie(
  keyring: Keyring,
  value: string,
  expected: DeviceBinding & { now?: number },
): boolean {
  try {
    if (value.length === 0 || value.length > MAX_COOKIE_CHARS) return false;
    const parts = value.split('.');
    if (parts.length !== 2) return false;
    const [body, mac] = parts as [string, string];
    let payload: unknown;
    try {
      payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    } catch {
      return false;
    }
    if (typeof payload !== 'object' || payload === null) return false;
    const p = payload as Partial<Payload>;
    if (typeof p.uid !== 'string' || typeof p.kid !== 'string' || typeof p.pca !== 'number' || typeof p.exp !== 'number') {
      return false;
    }
    const material = [keyring.current, keyring.previous].find((m) => m !== null && m.kid === p.kid);
    if (material === undefined || material === null) return false;
    const given = Buffer.from(mac, 'base64url');
    const want = sig(material.secret.reveal(), body);
    if (given.length !== want.length || !timingSafeEqual(given, want)) return false;
    if (p.uid !== expected.userId) return false;
    if (p.pca !== (expected.passwordChangedAt?.getTime() ?? 0)) return false;
    return (expected.now ?? Date.now()) < p.exp;
  } catch {
    return false;
  }
}

/** `Set-Cookie` header value. `Secure` only when the request was https. */
export function deviceCookieSetHeader(value: string, opts: { days: number; secure: boolean }): string {
  const attrs = [
    `${DEVICE_COOKIE_NAME}=${value}`,
    'HttpOnly',
    'SameSite=Strict',
    'Path=/api',
    `Max-Age=${opts.days * 86_400}`,
  ];
  if (opts.secure) attrs.push('Secure');
  return attrs.join('; ');
}

/** Pull the device cookie out of a `Cookie` request header. */
export function readDeviceCookie(cookieHeader: string | null | undefined): string | null {
  if (!cookieHeader) return null;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    if (part.slice(0, idx).trim() === DEVICE_COOKIE_NAME) return part.slice(idx + 1).trim() || null;
  }
  return null;
}

/** Pull the device token out of the mobile `X-Orqafy-Device` header (trimmed; empty or oversized -> null). */
export function readDeviceHeader(req: Request): string | null {
  const v = req.headers.get(DEVICE_HEADER_NAME)?.trim();
  if (!v || v.length > MAX_COOKIE_CHARS) return null;
  return v;
}

/** True when the request reached us over https (direct or via a proxy's X-Forwarded-Proto). */
export function isSecureRequest(req: Request): boolean {
  if (req.headers.get('x-forwarded-proto')?.split(',')[0]?.trim() === 'https') return true;
  try {
    return new URL(req.url).protocol === 'https:';
  } catch {
    return false;
  }
}

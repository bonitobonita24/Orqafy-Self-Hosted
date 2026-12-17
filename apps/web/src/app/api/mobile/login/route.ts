// Mobile login endpoint — issues a stateless bearer token (60d, HS256) for the
// Expo app. Every password check goes through the ORQ-69 throttle engine
// (`attemptPassword`, D-41): atomic limiters A/B/B2/C1/C24/G are consumed BEFORE
// the single bcrypt compare, so a locked account never reaches bcrypt and the
// 6th bad password gets 429 + Retry-After. Runs on the Node runtime because
// bcrypt + Prisma are not edge-compatible.
//
// ORQ-74: header `X-Orqafy-Device` in, `deviceToken` field out (200 only) — the web `orq_td`
// value; it bypasses limiters B/B2 only, never A/C1/C24/G (D-41).
//
// No Origin/CSRF check here (unlike the cookie login): this is a bearer login
// with no ambient cookie, so a cross-site page has nothing to ride on.
import { z } from 'zod';
import { prisma } from '@orqafy/db';
import { signMobileToken } from '../../../../lib/mobile-token';
import { getClientIp } from '../../../../server/login-throttle/client-ip';
import { signDeviceCookie, readDeviceHeader } from '../../../../server/login-throttle/device-cookie';
import { attemptPassword } from '../../../../server/login-throttle/engine';
import { createPrismaAttemptDeps } from '../../../../server/login-throttle/prisma-deps';

export const runtime = 'nodejs';

/** A login body is two short strings; anything bigger is rejected uncounted. */
const MAX_BODY_BYTES = 8 * 1024;

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

// Uniform 401 — NEVER distinguish "no such user" / "inactive" / "wrong password"
// (prevents user-enumeration; security.md — generic auth error).
function invalid(): Response {
  return Response.json({ error: 'Invalid credentials' }, { status: 401 });
}

function tooMany(retryAfterSec: number): Response {
  return Response.json(
    { error: 'Too many attempts' },
    { status: 429, headers: { 'Retry-After': String(retryAfterSec) } },
  );
}

const LOGIN_DISABLED_MESSAGE =
  'Password sign-in is turned off for this account after too many failed attempts. Ask an administrator to reset your password.';

// `disabled` is only ever returned for a CORRECT password on a C24-disabled account, so this
// distinct code does not let anyone tell unknown / wrong-password responses apart (DoD-6).
function loginDisabled(retryAfterSec: number): Response {
  return Response.json(
    { error: LOGIN_DISABLED_MESSAGE, code: 'login_disabled' },
    { status: 429, headers: { 'Retry-After': String(retryAfterSec) } },
  );
}

export async function POST(req: Request): Promise<Response> {
  const declared = Number(req.headers.get('content-length') ?? '0');
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return invalid();

  let body: unknown;
  try {
    const text = await req.text();
    if (Buffer.byteLength(text, 'utf8') > MAX_BODY_BYTES) return invalid();
    body = JSON.parse(text);
  } catch {
    return invalid();
  }

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) return invalid();

  const deps = createPrismaAttemptDeps(prisma);
  const deviceCookie = readDeviceHeader(req) ?? undefined;
  const result = await attemptPassword(deps, {
    action: 'mobile',
    ip: getClientIp(req),
    email: parsed.data.email,
    password: parsed.data.password,
    ...(deviceCookie !== undefined ? { deviceCookie } : {}),
  });

  if (result.kind === 'blocked') return tooMany(result.retryAfterSec);
  if (result.kind === 'disabled') return loginDisabled(result.retryAfterSec);
  if (result.kind !== 'ok') return invalid();

  const token = await signMobileToken(result.user.id);
  const deviceToken = signDeviceCookie(deps.config.keyring, {
    userId: result.user.id,
    passwordChangedAt: result.user.passwordChangedAt,
    days: deps.config.deviceCookieDays,
  });
  return Response.json({
    token,
    deviceToken,
    user: { id: result.user.id, name: result.user.name, email: result.user.email },
  });
}

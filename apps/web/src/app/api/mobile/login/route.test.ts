// ORQ-69 T7 (D-41): mobile bearer login runs through the shared throttle engine.
// DoD-11 (mobile half): the 6th bad password -> 429 + Retry-After, the correct
// password is then refused, and unknown / inactive / wrong all return the same
// 401 status + body. Prisma, bcrypt and the token signer are mocked.
import { describe, expect, it, vi, beforeEach } from 'vitest';

process.env.AUTH_SECRET ??= 'test-auth-secret-0123456789abcdef0123456789';

interface Row {
  id: string;
  name: string | null;
  email: string;
  isActive: boolean;
  passwordHash: string;
  passwordChangedAt: Date | null;
  passwordLoginDisabledAt: Date | null;
}
const rows = new Map<string, Row>();

vi.mock('@orqafy/db', () => ({
  prisma: {
    user: {
      findUnique: ({ where }: { where: { email?: string; id?: string } }) =>
        Promise.resolve(
          [...rows.values()].find((r) => (where.email !== undefined ? r.email === where.email : r.id === where.id)) ??
            null,
        ),
      update: () => Promise.resolve({}),
    },
    auditLog: { create: () => Promise.resolve({}) },
  },
}));
const verify = vi.fn((plain: string, hash: string) => Promise.resolve(hash === `h:${plain}`));
vi.mock('../../../../lib/password', () => ({ verifyPassword: verify }));
vi.mock('../../../../lib/mobile-token', () => ({ signMobileToken: (id: string) => Promise.resolve(`tok-${id}`) }));

const { POST } = await import('./route');
const { getLoginThrottleConfig } = await import('../../../../server/login-throttle/config');
const { signDeviceCookie, verifyDeviceCookie } = await import('../../../../server/login-throttle/device-cookie');

let n = 0;
function addUser(over: Partial<Row> = {}): Row {
  n += 1;
  const row: Row = {
    id: `u${n}`,
    name: 'U',
    email: `u${n}@ex.com`,
    isActive: true,
    passwordHash: 'h:right-password',
    passwordChangedAt: null,
    passwordLoginDisabledAt: null,
    ...over,
  };
  rows.set(row.id, row);
  return row;
}
function req(body: unknown, ip = '203.0.113.9', raw?: string, device?: string): Request {
  return new Request('http://localhost/api/mobile/login', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-orqafy-peer-ip': ip,
      ...(device === undefined ? {} : { 'x-orqafy-device': device }),
    },
    body: raw ?? JSON.stringify(body),
  });
}

describe('POST /api/mobile/login (throttled)', () => {
  beforeEach(() => {
    verify.mockClear();
  });

  it('returns a token for the correct password', async () => {
    const u = addUser();
    const res = await POST(req({ email: u.email, password: 'right-password' }, '198.51.100.1'));
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ token: `tok-${u.id}`, user: { id: u.id } });
  });

  it('DoD-11: 6th bad password -> 429 + Retry-After ~1800, and the correct password is refused while locked', async () => {
    const u = addUser();
    for (let i = 0; i < 5; i++) {
      const r = await POST(req({ email: u.email, password: 'nope' }, '198.51.100.2'));
      expect(r.status).toBe(401);
    }
    const sixth = await POST(req({ email: u.email, password: 'nope' }, '198.51.100.2'));
    expect(sixth.status).toBe(429);
    expect(Number(sixth.headers.get('Retry-After'))).toBeGreaterThan(1700);
    expect(Number(sixth.headers.get('Retry-After'))).toBeLessThanOrEqual(1800);
    expect(await sixth.json()).toEqual({ error: 'Too many attempts' });
    verify.mockClear();
    const good = await POST(req({ email: u.email, password: 'right-password' }, '198.51.100.2'));
    expect(good.status).toBe(429);
    expect(verify).not.toHaveBeenCalled();
  });

  it('unknown / inactive / wrong password give an identical 401 status + body, one bcrypt each', async () => {
    const real = addUser();
    const off = addUser({ isActive: false });
    const bodies: string[] = [];
    for (const email of [real.email, off.email, 'nobody@ex.com']) {
      verify.mockClear();
      const r = await POST(req({ email, password: 'right-password-x' }, '198.51.100.3'));
      expect(r.status).toBe(401);
      expect(verify).toHaveBeenCalledTimes(1);
      bodies.push(await r.text());
    }
    expect(new Set(bodies).size).toBe(1);
  });

  it('malformed JSON / schema-invalid / oversized body -> the same uniform 401', async () => {
    const bad1 = await POST(req(null, '198.51.100.4', '{not json'));
    const bad2 = await POST(req({ email: 'not-an-email', password: 'x' }, '198.51.100.4'));
    const big = await POST(req({ email: 'a@ex.com', password: 'x'.repeat(9000) }, '198.51.100.4'));
    for (const r of [bad1, bad2, big]) {
      expect(r.status).toBe(401);
      expect(await r.json()).toEqual({ error: 'Invalid credentials' });
    }
  });

  it('a password-login-disabled account is refused even with the right password (429, never a token)', async () => {
    const u = addUser({ passwordLoginDisabledAt: new Date() });
    const r = await POST(req({ email: u.email, password: 'right-password' }, '198.51.100.5'));
    expect(r.status).toBe(429);
    expect(r.headers.get('Retry-After')).not.toBeNull();
    const body = await r.text();
    expect(body).not.toContain('tok-');
    expect(JSON.parse(body)).toEqual({
      error:
        'Password sign-in is turned off for this account after too many failed attempts. Ask an administrator to reset your password.',
      code: 'login_disabled',
    });
  });
});

describe('POST /api/mobile/login trusted-device token (ORQ-74)', () => {
  const cfg = getLoginThrottleConfig();
  const tokenFor = (u: Row, over: { userId?: string; passwordChangedAt?: Date | null; now?: number } = {}) =>
    signDeviceCookie(cfg.keyring, {
      userId: over.userId ?? u.id,
      passwordChangedAt: over.passwordChangedAt === undefined ? u.passwordChangedAt : over.passwordChangedAt,
      days: cfg.deviceCookieDays,
      ...(over.now === undefined ? {} : { now: over.now }),
    });
  async function lockIp(ip: string): Promise<void> {
    for (let i = 0; i < cfg.b.points; i++) {
      await POST(req({ email: `throwaway${n}-${i}-${ip}@nowhere.test`, password: 'nope' }, ip));
    }
  }
  const login = (u: Row, ip: string, device?: string) =>
    POST(req({ email: u.email, password: 'right-password' }, ip, undefined, device));

  it('a successful login returns a deviceToken that verifies for that user', async () => {
    const u = addUser({ passwordChangedAt: new Date(1_700_000_000_000) });
    const res = await login(u, '198.51.100.20');
    expect(res.status).toBe(200);
    const body = (await res.json()) as { deviceToken: string };
    expect(typeof body.deviceToken).toBe('string');
    expect(
      verifyDeviceCookie(cfg.keyring, body.deviceToken, { userId: u.id, passwordChangedAt: u.passwordChangedAt }),
    ).toBe(true);
  });

  it('B-locked IP: no header -> 429; valid header -> 200 + fresh token', async () => {
    const ip = '198.51.100.21';
    await lockIp(ip);
    const u = addUser();
    expect((await login(u, ip)).status).toBe(429);
    const res = await login(u, ip, tokenFor(u));
    expect(res.status).toBe(200);
    expect(((await res.json()) as { deviceToken?: string }).deviceToken).toEqual(expect.any(String));
  });

  it('B-locked IP: forged / other-user / expired / stale-pca / garbage / oversized tokens get normal limits (429)', async () => {
    const ip = '198.51.100.22';
    await lockIp(ip);
    const u = addUser({ passwordChangedAt: new Date(1_700_000_000_000) });
    const other = addUser();
    const good = tokenFor(u);
    const [p, sg] = good.split('.') as [string, string];
    const bad: Record<string, string> = {
      forgedMac: `${p}.${sg.slice(0, -2)}AA`,
      otherUser: tokenFor(other),
      expired: tokenFor(u, { now: Date.now() - (cfg.deviceCookieDays + 1) * 86_400_000 }),
      stalePca: tokenFor(u, { passwordChangedAt: new Date(1_600_000_000_000) }),
      garbage: 'x',
      oversized: 'x'.repeat(2000),
    };
    for (const [name, v] of Object.entries(bad)) {
      const res = await login(u, ip, v);
      expect(res.status, name).toBe(429);
      expect(await res.text(), name).not.toContain('deviceToken');
    }
  });

  it('never bypasses limiter A: valid header + A.points wrong passwords -> correct password still 429', async () => {
    const ip = '198.51.100.23';
    const u = addUser();
    const dev = tokenFor(u);
    for (let i = 0; i < cfg.a.points; i++) {
      const r = await POST(req({ email: u.email, password: 'nope' }, ip, undefined, dev));
      expect(r.status).toBe(401);
    }
    const res = await login(u, ip, dev);
    expect(res.status).toBe(429);
  });

  it('401 / 429 / login_disabled responses carry no deviceToken', async () => {
    const u = addUser();
    const dev = tokenFor(u);
    const r401 = await POST(req({ email: u.email, password: 'nope' }, '198.51.100.24', undefined, dev));
    expect(r401.status).toBe(401);
    expect(await r401.text()).not.toContain('deviceToken');

    const ip = '198.51.100.25';
    await lockIp(ip);
    const r429 = await login(addUser(), ip, 'garbage');
    expect(r429.status).toBe(429);
    expect(await r429.text()).not.toContain('deviceToken');

    const off = addUser({ passwordLoginDisabledAt: new Date() });
    const rOff = await login(off, '198.51.100.26', tokenFor(off));
    expect(rOff.status).toBe(429);
    expect(await rOff.text()).not.toContain('deviceToken');
  });

  it('no header: behaviour unchanged for old clients (200 with token + user)', async () => {
    const u = addUser();
    const res = await login(u, '198.51.100.27');
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ token: `tok-${u.id}`, user: { id: u.id } });
  });
});

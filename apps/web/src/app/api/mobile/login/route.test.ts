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
function req(body: unknown, ip = '203.0.113.9', raw?: string): Request {
  return new Request('http://localhost/api/mobile/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-orqafy-peer-ip': ip },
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

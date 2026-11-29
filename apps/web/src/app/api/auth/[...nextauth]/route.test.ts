// ORQ-69 T6 (D-41): route-level tests for the web credentials login, run through the
// REAL Auth.js handlers (`handlers.POST`) with only Prisma + bcrypt mocked.
// DoD-1, DoD-3 (Set-Cookie round-trip), DoD-4, DoD-6 (web part), DoD-7 (route level), DoD-9,
// plus the wire-shape contract the next-auth/react `signIn()` client depends on
// (JSON `{ url: <absolute> }`, status 429 + Retry-After).
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const hoisted = vi.hoisted(() => {
  process.env.AUTH_SECRET = 'route-test-auth-secret-0123456789abcdef0123456789';
  delete process.env.AUTH_URL;
  delete process.env.VALKEY_URL;
  delete process.env.LOGIN_THROTTLE_ENABLED;
  return {
    users: new Map<string, Record<string, unknown>>(),
    audits: [] as Array<Record<string, unknown>>,
    findUnique: undefined as unknown as ReturnType<typeof import('vitest').vi.fn>,
    verify: undefined as unknown as ReturnType<typeof import('vitest').vi.fn>,
  };
});

vi.mock('@orqafy/db', () => {
  hoisted.findUnique = vi.fn(({ where }: { where: { email?: string; id?: string } }) =>
    Promise.resolve(
      [...hoisted.users.values()].find(
        (u) => (where.email !== undefined && u.email === where.email) || (where.id !== undefined && u.id === where.id),
      ) ?? null,
    ),
  );
  return {
    prisma: {
      user: {
        findUnique: hoisted.findUnique,
        update: vi.fn(({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
          const u = [...hoisted.users.values()].find((x) => x.id === where.id);
          if (u !== undefined) Object.assign(u, data);
          return Promise.resolve(u);
        }),
      },
      auditLog: {
        create: vi.fn(({ data }: { data: Record<string, unknown> }) => {
          hoisted.audits.push(data);
          return Promise.resolve(data);
        }),
      },
    },
  };
});

vi.mock('@/lib/password', () => {
  hoisted.verify = vi.fn((plain: string, hash: string) => Promise.resolve(hash === `h:${plain}`));
  return { verifyPassword: hoisted.verify, hashPassword: vi.fn() };
});

import { GET, POST } from './route';
import { getRateLimitStore } from '@/server/rate-limit';

const BASE = 'http://localhost:56483';
const PW = 'correct horse battery';

function addUser(id: string, email: string, over: Record<string, unknown> = {}): void {
  hoisted.users.set(id, {
    id,
    name: id,
    email,
    isActive: true,
    passwordHash: `h:${PW}`,
    passwordChangedAt: null,
    passwordLoginDisabledAt: null,
    ...over,
  });
}

interface LoginOpts {
  ip: string;
  email: string;
  password: string;
  headers?: Record<string, string>;
  cookie?: string;
  /** Drop the default same-origin Origin header. */
  noOrigin?: boolean;
  rawBody?: string;
}

async function csrf(): Promise<{ token: string; cookie: string }> {
  const res = await GET(new NextRequest(`${BASE}/api/auth/csrf`));
  const { csrfToken } = (await res.json()) as { csrfToken: string };
  const cookie = res.headers
    .getSetCookie()
    .map((c) => c.split(';')[0])
    .join('; ');
  return { token: csrfToken, cookie };
}

async function login(o: LoginOpts): Promise<Response> {
  const { token, cookie } = await csrf();
  const body = o.rawBody ?? new URLSearchParams({ csrfToken: token, email: o.email, password: o.password }).toString();
  const headers: Record<string, string> = {
    'content-type': 'application/x-www-form-urlencoded',
    'x-auth-return-redirect': '1',
    host: 'localhost:56483',
    'x-orqafy-peer-ip': o.ip,
    cookie: [cookie, o.cookie].filter((c) => c !== undefined && c !== '').join('; '),
    ...(o.noOrigin === true ? {} : { origin: BASE }),
    ...o.headers,
  };
  return POST(new NextRequest(`${BASE}/api/auth/callback/credentials`, { method: 'POST', headers, body }));
}

function cookiesOf(res: Response): Record<string, string> {
  const out: Record<string, string> = {};
  for (const c of res.headers.getSetCookie()) {
    const [pair] = c.split(';');
    const idx = (pair as string).indexOf('=');
    out[(pair as string).slice(0, idx)] = (pair as string).slice(idx + 1);
  }
  return out;
}

const cookieHeader = (m: Record<string, string>): string =>
  Object.entries(m)
    .map(([k, v]) => `${k}=${v}`)
    .join('; ');

/**
 * Auth.js (return-redirect mode) answers a failed credentials login with HTTP 200 and
 * `{ url: ...?error=CredentialsSignin&code=credentials }`; the client reads `error` from the url.
 */
async function kind(res: Response): Promise<'ok' | 'invalid' | 'blocked' | 'forbidden' | 'other'> {
  if (res.status === 429) return 'blocked';
  if (res.status === 403) return 'forbidden';
  if (res.status !== 200) return 'other';
  const data = (await res.clone().json()) as { url?: string };
  return data.url !== undefined && new URL(data.url).searchParams.has('error') ? 'invalid' : 'ok';
}

/** Spies every function on the shared rate-limit store, to assert it was never touched. */
function spyOnStore(): Array<{ mock: { calls: unknown[] } }> {
  const store = getRateLimitStore() as unknown as Record<string, unknown>;
  return Object.keys(store)
    .filter((k) => typeof store[k] === 'function')
    .map((k) => vi.spyOn(store as Record<string, never>, k as never) as unknown as { mock: { calls: unknown[] } });
}

let u = 0;
/** A fresh account per test: C1/C24 counters are per account and the store is a process singleton. */
function freshUser(): string {
  u += 1;
  addUser(`fresh${u}`, `fresh${u}@ex.com`);
  return `fresh${u}@ex.com`;
}

let n = 0;
/** Unique IP per test: the memory store is a process singleton. */
const freshIp = (): string => `198.51.100.${(n += 1)}`;

beforeEach(() => {
  hoisted.users.clear();
  hoisted.audits.length = 0;
  hoisted.verify.mockClear();
  hoisted.findUnique.mockClear();
  vi.restoreAllMocks();
  addUser('ux', 'x@ex.com');
  addUser('uy', 'y@ex.com');
});

describe('web credentials login (route level)', () => {
  it('success: 200 JSON with an absolute url, session cookie and the device cookie', async () => {
    const res = await login({ ip: freshIp(), email: 'y@ex.com', password: PW });
    expect(await kind(res)).toBe('ok');
    const data = (await res.json()) as { url: string };
    expect(() => new URL(data.url)).not.toThrow();
    const cookies = cookiesOf(res);
    expect(Object.keys(cookies).some((k) => k.endsWith('session-token'))).toBe(true);
    expect(cookies.orq_td).toBeTruthy();
    const raw = res.headers.getSetCookie().find((c) => c.startsWith('orq_td='));
    expect(raw).toMatch(/HttpOnly/);
    expect(raw).toMatch(/SameSite=Strict/);
    expect(raw).not.toMatch(/Secure/); // plain http
  });

  it('DoD-1: 6th wrong password -> 429 + Retry-After ~1800; correct password refused while locked', async () => {
    const ip = freshIp();
    for (let i = 0; i < 5; i += 1) {
      const r = await login({ ip, email: 'x@ex.com', password: 'wrong' });
      expect(await kind(r)).toBe('invalid');
      expect(r.headers.get('retry-after')).toBeNull();
    }
    const sixth = await login({ ip, email: 'x@ex.com', password: 'wrong' });
    expect(sixth.status).toBe(429);
    const ra = Number(sixth.headers.get('retry-after'));
    expect(ra).toBeGreaterThan(1700);
    expect(ra).toBeLessThanOrEqual(1800);
    expect(sixth.headers.get('content-type')).toMatch(/application\/json/);
    const data = (await sixth.json()) as { url: string };
    const u = new URL(data.url); // absolute or this throws (client does new URL(data.url))
    expect(u.pathname).toBe('/login');
    expect(u.searchParams.get('error')).toBe('CredentialsSignin');
    expect(u.searchParams.get('code')).toMatch(/^rate_limited/);
    expect(Number(u.searchParams.get('retry'))).toBe(ra);

    const verifyCallsBefore = hoisted.verify.mock.calls.length;
    const correct = await login({ ip, email: 'x@ex.com', password: PW });
    expect(correct.status).toBe(429);
    expect(cookiesOf(correct).orq_td).toBeUndefined();
    expect(hoisted.verify.mock.calls.length).toBe(verifyCallsBefore); // no bcrypt while locked
  });

  it('DoD-3: IP lock blocks Y@IP1; Y@IP2 ok; Y@IP1 with its device cookie ok; forged / other-account cookie does not bypass', async () => {
    addUser('uz', 'z@ex.com');
    const ip1 = freshIp();
    const ip2 = freshIp();
    const ip3 = freshIp();
    // Y signs in from IP3 first and receives the device cookie via Set-Cookie.
    const first = await login({ ip: ip3, email: 'y@ex.com', password: PW });
    expect(await kind(first)).toBe('ok');
    const yDevice = cookiesOf(first).orq_td as string;
    const z = await login({ ip: ip3, email: 'z@ex.com', password: PW });
    const zDevice = cookiesOf(z).orq_td as string;

    for (let i = 0; i < 30; i += 1) {
      await login({ ip: ip1, email: `nobody${i}@ex.com`, password: 'wrong' });
    }
    const blocked = await login({ ip: ip1, email: 'y@ex.com', password: PW });
    expect(blocked.status).toBe(429);

    const otherIp = await login({ ip: ip2, email: 'y@ex.com', password: PW });
    expect(await kind(otherIp)).toBe('ok');

    const withCookie = await login({ ip: ip1, email: 'y@ex.com', password: PW, cookie: `orq_td=${yDevice}` });
    expect(await kind(withCookie)).toBe('ok');

    const forged = await login({ ip: ip1, email: 'y@ex.com', password: PW, cookie: `orq_td=${yDevice.slice(0, -2)}xx` });
    expect(forged.status).toBe(429);
    const otherAccount = await login({ ip: ip1, email: 'y@ex.com', password: PW, cookie: `orq_td=${zDevice}` });
    expect(otherAccount.status).toBe(429);
  });

  it('DoD-4: an authenticated session keeps working (no throttle consulted) during an IP lock', async () => {
    const ip1 = freshIp();
    const ip2 = freshIp();
    const ok = await login({ ip: ip2, email: 'x@ex.com', password: PW });
    expect(await kind(ok)).toBe('ok');
    const sessionCookie = cookieHeader(
      Object.fromEntries(Object.entries(cookiesOf(ok)).filter(([k]) => k !== 'orq_td')),
    );

    for (let i = 0; i < 31; i += 1) await login({ ip: ip1, email: `nobody${i}@ex.com`, password: 'wrong' });
    expect((await login({ ip: ip1, email: 'y@ex.com', password: PW })).status).toBe(429);

    const spies = spyOnStore();
    const sess = await GET(
      new NextRequest(`${BASE}/api/auth/session`, {
        headers: { cookie: sessionCookie, 'x-orqafy-peer-ip': ip1, host: 'localhost:56483' },
      }),
    );
    expect(await kind(sess)).toBe('ok');
    const body = (await sess.json()) as { user?: { id?: string } };
    expect(body.user?.id).toBe('ux');
    expect(spies.every((s) => s.mock.calls.length === 0)).toBe(true);
  });

  it('DoD-6 (web): unknown, inactive, wrong-password and C24-disabled give an identical status + body; one bcrypt each', async () => {
    addUser('ui', 'inactive@ex.com', { isActive: false });
    addUser('ud', 'disabled@ex.com', { passwordLoginDisabledAt: new Date() });
    const cases = ['nobody@ex.com', 'inactive@ex.com', 'x@ex.com', 'disabled@ex.com'];
    const seen: Array<{ status: number; body: string }> = [];
    for (const email of cases) {
      hoisted.verify.mockClear();
      const res = await login({ ip: freshIp(), email, password: 'wrong-password' });
      expect(hoisted.verify).toHaveBeenCalledTimes(1);
      seen.push({ status: res.status, body: await res.text() });
    }
    for (const s of seen) expect(s).toEqual(seen[0]);
    expect(seen[0]?.status).toBe(200);
    expect(seen[0]?.body).toContain('error=CredentialsSignin');
  });

  it('disabled account + CORRECT password -> 429 with the distinct login_disabled code (no minutes); wrong password stays generic', async () => {
    addUser('ud2', 'disabled2@ex.com', { passwordLoginDisabledAt: new Date() });
    const good = await login({ ip: freshIp(), email: 'disabled2@ex.com', password: PW });
    expect(good.status).toBe(429);
    expect(good.headers.get('retry-after')).not.toBeNull();
    const url = new URL(((await good.json()) as { url: string }).url);
    expect(url.searchParams.get('code')).toBe('login_disabled');
    expect(url.searchParams.has('retry')).toBe(false);
    const bad = await login({ ip: freshIp(), email: 'disabled2@ex.com', password: 'wrong-password' });
    expect(bad.status).toBe(200);
    expect(new URL(((await bad.json()) as { url: string }).url).searchParams.get('code')).toBe('credentials');
  });

  it('DoD-7 (route level): spoofed X-Forwarded-For / X-Real-IP do not dodge the per-IP limiters', async () => {
    const ip = freshIp();
    for (let i = 0; i < 5; i += 1) {
      await login({
        ip,
        email: 'x@ex.com',
        password: 'wrong',
        headers: { 'x-forwarded-for': `6.6.6.${i}`, 'x-real-ip': `7.7.7.${i}` },
      });
    }
    const sixth = await login({
      ip,
      email: 'x@ex.com',
      password: 'wrong',
      headers: { 'x-forwarded-for': '8.8.8.8', 'x-real-ip': '9.9.9.9' },
    });
    expect(sixth.status).toBe(429);
  });

  describe('DoD-9: cross-site POST', () => {
    const storeSpies = spyOnStore;

    it.each([
      ['Origin != host', { origin: 'http://evil.example' }],
      ['Sec-Fetch-Site: cross-site', { 'sec-fetch-site': 'cross-site' }],
      ['Sec-Fetch-Site: same-site (sibling subdomain)', { 'sec-fetch-site': 'same-site' }],
    ])('%s -> 403 JSON with absolute url, no counter touched, no DB lookup', async (_n, headers) => {
      const spies = storeSpies();
      hoisted.findUnique.mockClear();
      const res = await login({ ip: freshIp(), email: 'x@ex.com', password: PW, headers });
      expect(res.status).toBe(403);
      const data = (await res.json()) as { url: string };
      const u = new URL(data.url);
      expect(u.pathname).toBe('/login');
      expect(u.searchParams.get('code')).toBe('forbidden');
      expect(spies.every((s) => s.mock.calls.length === 0)).toBe(true);
      expect(hoisted.findUnique).not.toHaveBeenCalled();
      expect(hoisted.verify).not.toHaveBeenCalled();
    });

    it('no Origin and no Sec-Fetch-Site -> 403 (fail closed)', async () => {
      const spies = storeSpies();
      const res = await login({ ip: freshIp(), email: 'x@ex.com', password: PW, noOrigin: true });
      expect(res.status).toBe(403);
      expect(spies.every((s) => s.mock.calls.length === 0)).toBe(true);
    });

    it('Sec-Fetch-Site: same-origin without an Origin header is accepted', async () => {
      const res = await login({
        ip: freshIp(),
        email: freshUser(),
        password: PW,
        noOrigin: true,
        headers: { 'sec-fetch-site': 'same-origin' },
      });
      expect(await kind(res)).toBe('ok');
    });

    it('honours x-forwarded-proto when comparing Origin (behind a TLS proxy)', async () => {
      const res = await login({
        ip: freshIp(),
        email: freshUser(),
        password: PW,
        headers: { origin: 'https://localhost:56483', 'x-forwarded-proto': 'https' },
      });
      expect(await kind(res)).toBe('ok');
      expect(res.headers.getSetCookie().find((c) => c.startsWith('orq_td='))).toMatch(/Secure/);
    });
  });

  describe('input caps', () => {
    it('body > 8 KiB -> uniform invalid, nothing counted, no DB lookup', async () => {
      const spies = spyOnStore();
      hoisted.findUnique.mockClear();
      const res = await login({ ip: freshIp(), email: 'x@ex.com', password: PW, rawBody: `email=x%40ex.com&password=${'a'.repeat(9000)}` });
      expect(await kind(res)).toBe('invalid');
      const u = new URL(((await res.json()) as { url: string }).url);
      expect(u.searchParams.get('error')).toBe('CredentialsSignin');
      expect(spies.every((s) => s.mock.calls.length === 0)).toBe(true);
      expect(hoisted.findUnique).not.toHaveBeenCalled();
    });

    it('password > 1024 bytes is refused even if it equals the stored one; email > 254 bytes too', async () => {
      const long = 'p'.repeat(1025);
      addUser('ul', 'long@ex.com', { passwordHash: `h:${long}` });
      const a = await login({ ip: freshIp(), email: 'long@ex.com', password: long });
      expect(await kind(a)).toBe('invalid');
      const b = await login({ ip: freshIp(), email: `${'e'.repeat(250)}@ex.com`, password: PW });
      expect(await kind(b)).toBe('invalid');
    });
  });

  it('a throwing store is fail-closed: 5xx JSON, never a login', async () => {
    const store = getRateLimitStore();
    vi.spyOn(store, 'peek').mockRejectedValue(new Error('boom'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const res = await login({ ip: freshIp(), email: 'x@ex.com', password: PW });
    expect(res.status).toBeGreaterThanOrEqual(500);
    expect(cookiesOf(res)['authjs.session-token']).toBeUndefined();
  });

  it('DoD-14 (web): no password or request body reaches console.* or audit metadata on a failed login', async () => {
    const SECRET_PW = 'S3cr3t-Literal-Zq9';
    const spies = (['log', 'warn', 'error', 'info', 'debug'] as const).map((m) =>
      vi.spyOn(console, m).mockImplementation(() => undefined),
    );
    await login({ ip: freshIp(), email: 'x@ex.com', password: SECRET_PW });
    const dump = JSON.stringify([...spies.map((s) => s.mock.calls), hoisted.audits]);
    expect(dump).not.toContain(SECRET_PW);
  });
});

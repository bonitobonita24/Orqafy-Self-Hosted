// ORQ-69 T0 spike — two load-bearing assumptions, characterised before the build.
// (a) INVERTED in T1: a client-sent X-Forwarded-For with no trusted proxy is ignored.
// (b) An AsyncLocalStorage store set around handlers.POST(req) is visible inside Credentials authorize().
// Sources: Auth.js (/websites/authjs_dev) authorize(credentials, request); csrf double-submit cookie.
import { AsyncLocalStorage } from 'node:async_hooks';
import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';
import NextAuth from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import { getClientIp } from './client-ip';

describe('ORQ-69 spike (a): client-IP hole is closed (T1)', () => {
  it('a client-sent X-Forwarded-For with no trusted proxy is ignored', () => {
    const req = new Request('http://localhost/api/auth/callback/credentials', {
      headers: { 'x-forwarded-for': '6.6.6.6', 'x-orqafy-peer-ip': '192.168.1.50' },
    });
    expect(getClientIp(req)).toBe('192.168.1.50');
    expect(getClientIp(req)).not.toBe('6.6.6.6');
  });
});

describe('ORQ-69 spike (b): ALS visible inside authorize()', () => {
  it('store set around handlers.POST(req) is readable in authorize()', async () => {
    const als = new AsyncLocalStorage<{ marker: string }>();
    let seen: { marker: string } | undefined;
    let authorizeCalls = 0;

    const { handlers } = NextAuth({
      providers: [
        Credentials({
          credentials: { email: {}, password: {} },
          authorize: () => {
            authorizeCalls += 1;
            seen = als.getStore();
            return null;
          },
        }),
      ],
      secret: 'x'.repeat(32),
      trustHost: true,
      session: { strategy: 'jwt' },
    });

    const base = 'http://localhost:56483';
    const csrfRes = await handlers.GET(new NextRequest(`${base}/api/auth/csrf`));
    const { csrfToken } = (await csrfRes.json()) as { csrfToken: string };
    const cookie = csrfRes.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; ');

    const body = new URLSearchParams({ csrfToken, email: 'a@b.co', password: 'pw' });
    const req = new NextRequest(`${base}/api/auth/callback/credentials`, {
      method: 'POST',
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        cookie,
        'x-auth-return-redirect': '1',
      },
      body,
    });

    await als.run({ marker: 'wrapper-ctx' }, () => handlers.POST(req));

    expect(authorizeCalls).toBe(1);
    expect(seen).toEqual({ marker: 'wrapper-ctx' });
  });
});
